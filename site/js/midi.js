// Minimal Standard MIDI File (SMF) parser plus melody extraction.
// Handles formats 0 and 1, running status, meta and sysex events.

import { gmName, isBackingProgram } from './gm.js';

class Reader {
  constructor(buffer) {
    this.view = new DataView(buffer);
    this.pos = 0;
  }
  get eof() { return this.pos >= this.view.byteLength; }
  u8() { return this.view.getUint8(this.pos++); }
  u16() { const v = this.view.getUint16(this.pos); this.pos += 2; return v; }
  u32() { const v = this.view.getUint32(this.pos); this.pos += 4; return v; }
  str(n) {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  varlen() {
    let v = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      v = (v << 7) | (b & 0x7f);
      if (!(b & 0x80)) return v;
    }
    throw new Error('Invalid variable-length quantity');
  }
}

/**
 * After a meta or sysex event running status is cleared, so a well-formed next
 * event is a delta time followed by a status byte (>= 0x80). Used to spot meta
 * events whose declared length is wrong.
 */
function startsEvent(view, pos, end) {
  if (pos >= end) return true;
  let p = pos;
  for (let i = 0; ; i++) {
    if (p >= end || i === 4) return false;
    if (!(view.getUint8(p++) & 0x80)) break;
  }
  return p < end && (view.getUint8(p) & 0x80) !== 0;
}

/**
 * Some exporters write a text meta event (track name, lyric...) whose length
 * byte is shorter than the text. If the declared length leaves the reader in
 * the middle of the text, extend it to the first point where a real event
 * starts. Longer-than-declared text only; anything else is left as written.
 */
function repairTextLength(view, start, len, end) {
  if (startsEvent(view, start + len, end)) return len;
  for (let extra = 1; extra <= 32 && start + len + extra <= end; extra++) {
    if (startsEvent(view, start + len + extra, end)) return len + extra;
  }
  return len;
}

/**
 * Parse a MIDI file.
 * @param {ArrayBuffer} buffer
 * @returns {{ format, ppq, tempos, timeSignatures, keySignatures, tracks }}
 */
export function parseMidi(buffer) {
  const r = new Reader(buffer);
  if (r.str(4) !== 'MThd') throw new Error('Not a MIDI file (missing MThd header)');
  const headerLen = r.u32();
  const format = r.u16();
  const nTracks = r.u16();
  const division = r.u16();
  r.pos = 8 + headerLen;
  if (division & 0x8000) throw new Error('SMPTE time division is not supported');

  const result = {
    format,
    ppq: division,
    tempos: [],
    timeSignatures: [],
    keySignatures: [],
    tracks: [],
  };

  for (let t = 0; t < nTracks && !r.eof; t++) {
    const id = r.str(4);
    const len = r.u32();
    const end = r.pos + len;
    if (id !== 'MTrk') { r.pos = end; continue; }

    const track = { name: '', instrument: null, programs: {}, channels: new Set(), notes: [] };
    const open = new Map(); // `${ch}:${pitch}` -> stack of note-ons
    let tick = 0;
    let status = 0;

    while (r.pos < end) {
      tick += r.varlen();
      let b = r.u8();
      if (b & 0x80) {
        status = b;
        if (b < 0xf0) b = r.u8();
      } else if (!status) {
        throw new Error('Running status with no previous status byte');
      }

      if (status === 0xff) {
        const type = r.u8();
        let mlen = r.varlen();
        const start = r.pos;
        if (type >= 0x01 && type <= 0x0f) mlen = repairTextLength(r.view, start, mlen, end);
        if (type === 0x03) track.name = r.str(mlen);
        else if (type === 0x51 && mlen === 3) {
          result.tempos.push({ tick, usPerQuarter: (r.u8() << 16) | (r.u8() << 8) | r.u8() });
        } else if (type === 0x58 && mlen >= 2) {
          result.timeSignatures.push({ tick, num: r.u8(), den: Math.pow(2, r.u8()) });
        } else if (type === 0x59 && mlen === 2) {
          const sf = (r.u8() << 24) >> 24; // signed
          result.keySignatures.push({ tick, sf, minor: r.u8() === 1 });
        }
        r.pos = start + mlen;
        status = 0; // meta events cancel running status
        if (type === 0x2f) break;
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        r.pos += r.varlen();
        status = 0;
        continue;
      }

      const kind = status & 0xf0;
      const ch = status & 0x0f;
      const d1 = b;
      const d2 = kind === 0xc0 || kind === 0xd0 ? 0 : r.u8();

      if (kind === 0x90 && d2 > 0) {
        const key = `${ch}:${d1}`;
        if (!open.has(key)) open.set(key, []);
        open.get(key).push({ tick, velocity: d2 });
      } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
        const stack = open.get(`${ch}:${d1}`);
        if (stack && stack.length) {
          const on = stack.shift();
          track.notes.push({
            pitch: d1, channel: ch, startTick: on.tick,
            durTicks: Math.max(1, tick - on.tick), velocity: on.velocity,
          });
          track.channels.add(ch);
        }
      } else if (kind === 0xc0) {
        if (track.instrument === null) track.instrument = d1;
        if (!(ch in track.programs)) track.programs[ch] = d1; // first program per channel
      }
    }
    r.pos = end;
    track.notes.sort((a, b) => a.startTick - b.startTick || b.pitch - a.pitch);
    track.channels = [...track.channels];
    result.tracks.push(track);
  }

  for (const k of ['tempos', 'timeSignatures', 'keySignatures']) {
    result[k].sort((a, b) => a.tick - b.tick);
  }
  return result;
}

// --- Parts and melody extraction -------------------------------------------
//
// A MIDI "track" is not one instrument: format 0 files put every instrument in a
// single track, and a format 1 track can carry several channels. The unit the app
// works with is therefore a *part*: the notes of one channel within one track.

/**
 * Reduce notes to a single melodic line (the "skyline"). A note becomes a melody
 * note only if it reaches the top of whatever is sounding when it starts, so bass
 * and inner voices that begin underneath a held melody note are ignored. Overlaps
 * shorter than a 32nd note count as legato, not as a held note, and notes shorter
 * than a 128th are dropped (sample-library keyswitches, stray taps).
 *
 * With `chords: true` the notes that start together with a melody note are kept
 * as well, in `pitches` (ascending, always including the melody note on top).
 * "Together" allows for a slightly rolled or hand-played chord: onsets within a
 * 32nd note of the first one. Without it every note has a single pitch, and
 * onsets must match exactly.
 * @param {{pitch, startTick, durTicks}[]} notes sorted by startTick
 * @param {number} ppq
 * @param {{chords?: boolean}} [opts]
 */
export function skyline(notes, ppq, { chords = false } = {}) {
  const minTicks = Math.max(1, Math.round(ppq / 32));
  const legato = Math.round(ppq / 8);
  const together = chords ? minTicks : 0;
  const src = notes.filter((n) => n.durTicks >= minTicks);
  const melody = [];
  let sounding = [];
  for (let i = 0; i < src.length;) {
    const t = src[i].startTick;
    const group = [];
    while (i < src.length && src[i].startTick - t <= together) group.push(src[i++]);

    sounding = sounding.filter((n) => n.startTick + n.durTicks - t > legato);
    const top = group.reduce((a, b) => (b.pitch > a.pitch || (b.pitch === a.pitch && b.durTicks > a.durTicks) ? b : a));
    const heldMax = sounding.reduce((m, n) => Math.max(m, n.pitch), -1);
    if (top.pitch >= heldMax) {
      const prev = melody[melody.length - 1];
      if (prev && prev.durTicks > t - prev.startTick) prev.durTicks = t - prev.startTick;
      const note = { pitch: top.pitch, startTick: t, durTicks: top.durTicks };
      if (chords) note.pitches = [...new Set(group.map((n) => n.pitch))].sort((a, b) => a - b);
      melody.push(note);
    }
    sounding.push(...group);
  }
  return melody;
}

const BACKING_NAME = /\b(bass|drums?|perc(ussion)?|pads?|chords?|rhythm|comp|accomp\w*|backing|harmony|strings?)\b/i;
const MELODY_NAME = /\b(melody|lead|vocals?|voice|solo|sing(er)?|theme|tune)\b/i;

/**
 * How melody-like is a part? Higher is better. Roughly 0..4.
 *  - monophony: melody notes / all notes (1 for a single line, low for chords)
 *  - coverage:  fraction of the song the melody line is sounding
 *  - register:  melodies sit above bass lines (0 at E2 and below, 1 from C4 up)
 *  - name:      "melody"/"vocal"/"lead" up, "bass"/"drums"/"chords"/"strings"/pads down
 */
function melodyScore(part, span) {
  const { melody, noteCount } = part;
  const monophony = noteCount ? melody.length / noteCount : 0;
  const sounded = melody.reduce((s, n) => s + n.durTicks, 0);
  const coverage = span > 0 ? Math.min(1, sounded / span) : 0;
  const pitches = melody.map((n) => n.pitch).sort((a, b) => a - b);
  const median = pitches[Math.floor(pitches.length / 2)];
  const register = Math.max(0, Math.min(1, (median - 40) / 20));
  let name = 0;
  if (MELODY_NAME.test(part.trackName)) name += 1.5;
  if (BACKING_NAME.test(part.trackName) || isBackingProgram(part.program)) name -= 1;
  return 2 * monophony + coverage + register + name;
}

const partsCache = new WeakMap();

/**
 * The pitched parts of a song, in file order. Percussion (channel 10) is skipped.
 * Each part: { id, trackIndex, channel, name, trackName, program, noteCount,
 *              melody, score, notes }.
 */
export function listParts(midi) {
  if (partsCache.has(midi)) return partsCache.get(midi);

  // A channel's program may be set in a different track than its notes.
  const globalProgram = {};
  for (const t of midi.tracks) for (const [ch, p] of Object.entries(t.programs || {})) globalProgram[ch] ??= p;

  const parts = [];
  midi.tracks.forEach((track, trackIndex) => {
    const byChannel = new Map();
    for (const n of track.notes) {
      if (n.channel === 9) continue;
      if (!byChannel.has(n.channel)) byChannel.set(n.channel, []);
      byChannel.get(n.channel).push(n);
    }
    for (const [channel, notes] of byChannel) {
      const program = track.programs?.[channel] ?? globalProgram[channel] ?? null;
      const melody = skyline(notes, midi.ppq);
      if (!melody.length) continue;
      const trackName = track.name.trim();
      const gm = gmName(program);
      let name;
      if (byChannel.size > 1) name = gm ? `${trackName ? `${trackName} – ` : ''}${gm}` : `${trackName || `Track ${trackIndex + 1}`} – channel ${channel + 1}`;
      else name = trackName || gm || `Track ${trackIndex + 1}`;
      parts.push({ id: `${trackIndex}:${channel}`, trackIndex, channel, name, trackName, program, noteCount: notes.length, melody, notes });
    }
  });

  // Disambiguate identical labels (e.g. two pianos).
  const seen = new Map();
  for (const p of parts) seen.set(p.name, (seen.get(p.name) || 0) + 1);
  for (const p of parts) if (seen.get(p.name) > 1) p.name += ` (channel ${p.channel + 1})`;

  let first = Infinity, last = 0;
  for (const p of parts) for (const n of p.notes) {
    first = Math.min(first, n.startTick);
    last = Math.max(last, n.startTick + n.durTicks);
  }
  for (const p of parts) p.score = melodyScore(p, last - first);

  partsCache.set(midi, parts);
  return parts;
}

/** One part by id, or undefined. */
export function getPart(midi, id) {
  return listParts(midi).find((p) => p.id === id);
}

/** The single-line melody of a part (see `skyline`). */
export function extractMelody(midi, partId) {
  const part = getPart(midi, partId);
  return part ? part.melody : [];
}

/**
 * The part as a line of chords: like `extractMelody`, but each note also carries
 * `pitches`, everything that starts with it (see `skyline`). Single notes have a
 * one-element `pitches`. The top of `pitches` is `pitch`.
 */
export function extractChords(midi, partId) {
  const part = getPart(midi, partId);
  if (!part) return [];
  part.chords ??= skyline(part.notes, midi.ppq, { chords: true });
  return part.chords;
}

/** Id of the part most likely to be the tune, or null when the file has no pitched notes. */
export function defaultPart(midi) {
  const parts = listParts(midi);
  if (!parts.length) return null;
  return parts.reduce((a, b) => (b.score > a.score ? b : a)).id;
}

/** Song-level metadata with sensible defaults. */
export function songMeta(midi) {
  const ts = midi.timeSignatures[0] || { num: 4, den: 4 };
  const ks = midi.keySignatures[0] || { sf: 0, minor: false };
  const tempo = midi.tempos[0] || { usPerQuarter: 500000 };
  return {
    timeSig: { num: ts.num, den: ts.den },
    keySf: ks.sf,
    bpm: Math.round(60000000 / tempo.usPerQuarter),
  };
}

// --- Writer (used to generate the bundled sample songs and in tests) ------

function varlenBytes(v) {
  const bytes = [v & 0x7f];
  while ((v >>= 7)) bytes.unshift((v & 0x7f) | 0x80);
  return bytes;
}

/**
 * Write a MIDI file: a conductor track (tempo, time and key signature) plus the
 * song's parts. Without `parts` the song is a single melody part, as before.
 * @param {{ ppq?, bpm?, timeSig?, keySf?, name?, program?, format?: 0|1,
 *           notes?: Note[],
 *           parts?: { name?, channel?, program?, notes: Note[] }[] }} song
 *   where Note = { pitch, startTick, durTicks, velocity? }. `format: 0` merges
 *   everything into a single track, like many downloaded files.
 * @returns {Uint8Array}
 */
export function writeMidi(song) {
  const ppq = song.ppq || 480;
  const bpm = song.bpm || 100;
  const ts = song.timeSig || { num: 4, den: 4 };
  const us = Math.round(60000000 / bpm);
  const meta = (tick, bytes) => ({ tick, bytes, order: -1 });
  const conductor = [
    meta(0, [0xff, 0x51, 3, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff]),
    meta(0, [0xff, 0x58, 4, ts.num, Math.log2(ts.den), 24, 8]),
    meta(0, [0xff, 0x59, 2, (song.keySf || 0) & 0xff, 0]),
  ];
  const parts = song.parts || [{ name: song.name || 'Melody', program: song.program || 0, notes: song.notes }];

  const partEvents = parts.map((p, i) => {
    const ch = p.channel ?? i;
    const events = [];
    if (p.name) events.push(meta(0, [0xff, 0x03, p.name.length, ...[...p.name].map((c) => c.charCodeAt(0) & 0x7f)]));
    if (p.program !== undefined && p.program !== null) events.push(meta(0, [0xc0 | ch, p.program]));
    for (const n of p.notes) {
      events.push({ tick: n.startTick, bytes: [0x90 | ch, n.pitch, n.velocity || 90], order: 1 });
      events.push({ tick: n.startTick + n.durTicks, bytes: [0x80 | ch, n.pitch, 0], order: 0 });
    }
    return events;
  });

  const trackData = (events) => {
    events.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const out = [];
    let last = 0;
    for (const e of events) {
      out.push(...varlenBytes(e.tick - last), ...e.bytes);
      last = e.tick;
    }
    out.push(0, 0xff, 0x2f, 0);
    return out;
  };
  const chunk = (id, data) => [
    ...[...id].map((c) => c.charCodeAt(0)),
    (data.length >>> 24) & 0xff, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff,
    ...data,
  ];

  const format = song.format === 0 ? 0 : 1;
  const tracks = format === 0
    ? [trackData([...conductor, ...partEvents.flat()])]
    : [trackData(conductor), ...partEvents.map(trackData)];
  return new Uint8Array([
    ...chunk('MThd', [0, format, 0, tracks.length, (ppq >> 8) & 0xff, ppq & 0xff]),
    ...tracks.flatMap((t) => chunk('MTrk', t)),
  ]);
}
