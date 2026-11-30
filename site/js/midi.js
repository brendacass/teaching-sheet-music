// Minimal Standard MIDI File (SMF) parser plus melody extraction.
// Handles formats 0 and 1, running status, meta and sysex events.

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

    const track = { name: '', instrument: null, channels: new Set(), notes: [] };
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
        const mlen = r.varlen();
        const start = r.pos;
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
      } else if (kind === 0xc0 && track.instrument === null) {
        track.instrument = d1;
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

/** Tracks that contain pitched (non-percussion) notes, with their original index. */
export function playableTracks(midi) {
  return midi.tracks
    .map((track, index) => ({
      index,
      name: track.name || `Track ${index + 1}`,
      noteCount: track.notes.filter((n) => n.channel !== 9).length,
    }))
    .filter((t) => t.noteCount > 0);
}

/**
 * Reduce a track to a single-line melody: at each onset keep the highest note,
 * and cut notes off where the next one starts.
 */
export function extractMelody(midi, trackIndex) {
  const notes = midi.tracks[trackIndex].notes.filter((n) => n.channel !== 9);
  const melody = [];
  for (const n of notes) {
    const prev = melody[melody.length - 1];
    if (prev && prev.startTick === n.startTick) {
      if (n.pitch > prev.pitch) prev.pitch = n.pitch;
      continue;
    }
    melody.push({ pitch: n.pitch, startTick: n.startTick, durTicks: n.durTicks });
  }
  for (let i = 0; i < melody.length - 1; i++) {
    const gap = melody[i + 1].startTick - melody[i].startTick;
    if (melody[i].durTicks > gap) melody[i].durTicks = gap;
  }
  return melody;
}

/** Default track: the one with the most notes. */
export function defaultTrack(midi) {
  const tracks = playableTracks(midi);
  if (!tracks.length) return -1;
  return tracks.reduce((a, b) => (b.noteCount > a.noteCount ? b : a)).index;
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
 * Write a format-1 MIDI file with a conductor track and one melody track.
 * @param {{ ppq?, bpm?, timeSig?, keySf?, name?, program?, notes:[{pitch,startTick,durTicks,velocity?}] }} song
 * @returns {Uint8Array}
 */
export function writeMidi(song) {
  const ppq = song.ppq || 480;
  const bpm = song.bpm || 100;
  const ts = song.timeSig || { num: 4, den: 4 };
  const us = Math.round(60000000 / bpm);
  const conductor = [
    0, 0xff, 0x51, 3, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff,
    0, 0xff, 0x58, 4, ts.num, Math.log2(ts.den), 24, 8,
    0, 0xff, 0x59, 2, (song.keySf || 0) & 0xff, 0,
    0, 0xff, 0x2f, 0,
  ];
  const events = [];
  for (const n of song.notes) {
    events.push({ tick: n.startTick, bytes: [0x90, n.pitch, n.velocity || 90], order: 1 });
    events.push({ tick: n.startTick + n.durTicks, bytes: [0x80, n.pitch, 0], order: 0 });
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const name = [...(song.name || 'Melody')].map((c) => c.charCodeAt(0) & 0x7f);
  const melody = [0, 0xff, 0x03, name.length, ...name, 0, 0xc0, song.program || 0];
  let last = 0;
  for (const e of events) {
    melody.push(...varlenBytes(e.tick - last), ...e.bytes);
    last = e.tick;
  }
  melody.push(0, 0xff, 0x2f, 0);

  const chunk = (id, data) => [
    ...[...id].map((c) => c.charCodeAt(0)),
    (data.length >>> 24) & 0xff, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff,
    ...data,
  ];
  return new Uint8Array([
    ...chunk('MThd', [0, 1, 0, 2, (ppq >> 8) & 0xff, ppq & 0xff]),
    ...chunk('MTrk', conductor),
    ...chunk('MTrk', melody),
  ]);
}
