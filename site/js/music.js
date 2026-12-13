// Pitch spelling, staff geometry, durations and key signatures.
// Pure functions only (no DOM), so they can be unit-tested in Node.

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

const SHARP_SPELLING = [
  ['C', 0], ['C', 1], ['D', 0], ['D', 1], ['E', 0], ['F', 0],
  ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['A', 1], ['B', 0],
];
const FLAT_SPELLING = [
  ['C', 0], ['D', -1], ['D', 0], ['E', -1], ['E', 0], ['F', 0],
  ['G', -1], ['G', 0], ['A', -1], ['A', 0], ['B', -1], ['B', 0],
];

export const ACCIDENTAL_GLYPH = { '-1': '♭', '0': '♮', '1': '♯' };

/** Spell a MIDI note as { letter, alter, octave }. */
export function spell(midi, preferFlats = false) {
  const pc = ((midi % 12) + 12) % 12;
  const [letter, alter] = (preferFlats ? FLAT_SPELLING : SHARP_SPELLING)[pc];
  return { letter, alter, octave: Math.floor(midi / 12) - 1 };
}

/** Human-readable name, e.g. "C♯4" or "B♭3". */
export function noteName(midi, preferFlats = false) {
  const s = spell(midi, preferFlats);
  const acc = s.alter === 0 ? '' : ACCIDENTAL_GLYPH[s.alter];
  return `${s.letter}${acc}${s.octave}`;
}

/** Parse "C4", "F#4", "Bb3", "C♯5" into a MIDI number. */
export function parseNoteName(name) {
  const m = /^([A-Ga-g])([#♯b♭]*)(-?\d+)$/.exec(name.trim());
  if (!m) throw new Error(`Bad note name: ${name}`);
  const base = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()];
  let alter = 0;
  for (const ch of m[2]) alter += ch === '#' || ch === '♯' ? 1 : -1;
  return (parseInt(m[3], 10) + 1) * 12 + base + alter;
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Fractional MIDI number for a frequency. */
export function freqToMidi(freq) {
  return 69 + 12 * Math.log2(freq / 440);
}

/** Diatonic step count from C-1; one step per letter name. */
export function diatonicIndex(sp) {
  return sp.octave * 7 + LETTERS.indexOf(sp.letter);
}

// Diatonic index of each clef's bottom staff line.
export const CLEFS = {
  treble: { bottom: diatonicIndex({ letter: 'E', octave: 4 }) }, // E4
  bass: { bottom: diatonicIndex({ letter: 'G', octave: 2 }) },   // G2
};

/**
 * Staff position: 0 = bottom line, 1 = first space, 2 = second line ... 8 = top line.
 * Negative / >8 values need ledger lines.
 */
export function staffPosition(sp, clef) {
  return diatonicIndex(sp) - CLEFS[clef].bottom;
}

// --- Key signatures -------------------------------------------------------

const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];
// Staff positions of key-signature accidentals on the treble staff.
const TREBLE_SHARP_POS = [8, 5, 9, 6, 3, 7, 4];
const TREBLE_FLAT_POS = [4, 7, 3, 6, 2, 5, 1];

/** Map letter -> alteration implied by a key signature (sf = sharps>0 / flats<0). */
export function keyAlterations(sf) {
  const map = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
  if (sf > 0) SHARP_ORDER.slice(0, sf).forEach((l) => { map[l] = 1; });
  if (sf < 0) FLAT_ORDER.slice(0, -sf).forEach((l) => { map[l] = -1; });
  return map;
}

/** Glyphs and staff positions to draw a key signature. */
export function keySignatureGlyphs(sf, clef) {
  const shift = clef === 'bass' ? -2 : 0;
  if (sf > 0) return TREBLE_SHARP_POS.slice(0, sf).map((p) => ({ glyph: '♯', pos: p + shift }));
  if (sf < 0) return TREBLE_FLAT_POS.slice(0, -sf).map((p) => ({ glyph: '♭', pos: p + shift }));
  return [];
}

/** Transpose a key signature by a number of semitones, keeping it within 6 sharps / 5 flats. */
export function transposeKey(sf, semitones) {
  let k = (((sf + 7 * semitones) % 12) + 12) % 12; // 0..11 sharps
  if (k > 6) k -= 12;
  return k;
}

// --- Durations ------------------------------------------------------------

const DURATIONS = [
  { beats: 4, type: 'whole', dots: 0 },
  { beats: 3, type: 'half', dots: 1 },
  { beats: 2, type: 'half', dots: 0 },
  { beats: 1.5, type: 'quarter', dots: 1 },
  { beats: 1, type: 'quarter', dots: 0 },
  { beats: 0.75, type: 'eighth', dots: 1 },
  { beats: 0.5, type: 'eighth', dots: 0 },
  { beats: 0.25, type: 'sixteenth', dots: 0 },
];

/** Nearest notated value for a duration measured in quarter notes. */
export function quantizeDuration(quarters) {
  let best = DURATIONS[0];
  for (const d of DURATIONS) {
    if (Math.abs(Math.log2(d.beats / quarters)) < Math.abs(Math.log2(best.beats / quarters))) best = d;
  }
  return { ...best };
}

// --- Rests ------------------------------------------------------------------
//
// Time is counted in sixteenths ("units", u) so rest arithmetic stays in integers.

const REST_VALUES = [
  { u: 16, type: 'whole', dots: 0, base: 16 },
  { u: 12, type: 'half', dots: 1, base: 8 },
  { u: 8, type: 'half', dots: 0, base: 8 },
  { u: 6, type: 'quarter', dots: 1, base: 4 },
  { u: 4, type: 'quarter', dots: 0, base: 4 },
  { u: 3, type: 'eighth', dots: 1, base: 2 },
  { u: 2, type: 'eighth', dots: 0, base: 2 },
  { u: 1, type: 'sixteenth', dots: 0, base: 1 },
];

/**
 * Write a stretch of silence as rests, never across a bar line. A rest that fills
 * its bar is a whole-bar rest (a whole rest in any time signature). Otherwise a
 * rest is as long as possible while starting on a multiple of its own length, so
 * three beats of rest starting on beat 2 read as quarter + half, not half + quarter.
 * @param {number} startU  where the silence starts, in sixteenths from the song start
 * @param {number} lenU    how long it lasts
 * @param {number} measureU  length of a bar
 * @returns {{measure, type, dots, beats, measureRest}[]}
 */
export function splitRest(startU, lenU, measureU) {
  const out = [];
  let pos = startU, left = lenU;
  while (left > 0) {
    const measure = Math.floor(pos / measureU);
    const offset = pos - measure * measureU;
    const room = Math.min(left, measureU - offset);
    if (offset === 0 && room === measureU) {
      out.push({ measure, type: 'whole', dots: 0, beats: measureU / 4, measureRest: true });
    } else {
      let q = offset, r = room;
      while (r > 0) {
        const v = REST_VALUES.find((c) => c.u === r && q % c.base === 0)
          || REST_VALUES.find((c) => !c.dots && c.u <= r && q % c.u === 0);
        out.push({ measure, type: v.type, dots: v.dots, beats: v.u / 4, measureRest: false });
        q += v.u;
        r -= v.u;
      }
    }
    pos += room;
    left -= room;
  }
  return out;
}

/** A note shorter than this fraction of the time to the next note is followed by a rest; longer is just legato. */
const LEGATO = 0.7;

// --- Building the notation model -------------------------------------------

/**
 * Turn a melody (sounding pitches) into notes ready to draw for a given instrument.
 * @param melody   [{ pitch, startTick, durTicks, pitches? }]; `pitches` makes the note a chord
 * @returns {{ notes, rests, keySf, preferFlats, timeSig }}  `rests` are kept apart from `notes` so a
 *          note's index is still its place in `melody`
 * @param opts     { ppq, timeSig:{num,den}, keySf, writtenOffset, octaveShift, clef }
 *   writtenOffset: written pitch = sounding pitch - writtenOffset (e.g. 12 for recorder).
 */
export function buildNotation(melody, opts) {
  const { ppq, timeSig, octaveShift = 0, writtenOffset = 0 } = opts;
  const transposeSemis = -writtenOffset; // sounding -> written, ignoring octave shift
  const keySf = transposeKey(opts.keySf || 0, transposeSemis);
  const preferFlats = keySf < 0;
  const measureTicks = ppq * 4 * (timeSig.num / timeSig.den);
  const keyAlter = keyAlterations(keySf);
  const notes = [];
  const rests = []; // each has `before`: the index of the note it comes just before
  const unit = (tick) => Math.round((tick * 4) / ppq);
  const measureU = Math.round(measureTicks * 4 / ppq);
  let barState = {};
  let lastMeasure = -1;

  if (melody.length && unit(melody[0].startTick) > 0) {
    for (const r of splitRest(0, unit(melody[0].startTick), measureU)) rests.push({ ...r, before: 0 });
  }

  for (const [i, n] of melody.entries()) {
    const measure = Math.floor(n.startTick / measureTicks);
    if (measure !== lastMeasure) { barState = {}; lastMeasure = measure; }
    // A chord is every pitch that starts together, low to high; a plain note is a chord of one.
    const pitches = n.pitches && n.pitches.length ? n.pitches : [n.pitch];
    const chord = pitches.map((pitch) => {
      const sounding = pitch + 12 * octaveShift;
      const written = sounding - writtenOffset;
      const sp = spell(written, preferFlats);
      const key = sp.letter + sp.octave;
      const current = key in barState ? barState[key] : keyAlter[sp.letter];
      let accidental = null;
      if (sp.alter !== current) {
        accidental = ACCIDENTAL_GLYPH[sp.alter];
        barState[key] = sp.alter;
      }
      return {
        sounding,
        written,
        spelled: sp,
        name: noteName(written, preferFlats),
        soundingName: noteName(sounding, preferFlats),
        accidental,
      };
    });
    const top = chord[chord.length - 1];

    // Written length. A note that runs on into the next one (most of the way, as
    // legato playing does) gets the whole interval; a shorter one keeps its own
    // length and the rest of the interval becomes rests.
    let duration = quantizeDuration(n.durTicks / ppq);
    let gapU = 0;
    const next = melody[i + 1];
    if (next) {
      const interval = next.startTick - n.startTick;
      if (n.durTicks >= LEGATO * interval) {
        if (interval <= 4 * ppq) duration = quantizeDuration(interval / ppq);
      } else {
        gapU = unit(next.startTick) - unit(n.startTick) - Math.round(duration.beats * 4);
      }
    }

    // The note's own fields describe its top pitch (the melody note); `chord` and
    // `pitches` carry the whole chord. `name` lists every pitch.
    notes.push({
      sounding: top.sounding,
      written: top.written,
      spelled: top.spelled,
      name: chord.map((c) => c.name).join(' + '),
      soundingName: chord.map((c) => c.soundingName).join(' + '),
      accidental: top.accidental,
      chord,
      pitches: chord.map((c) => c.sounding),
      measure,
      ...duration,
    });
    if (gapU > 0) {
      for (const r of splitRest(unit(n.startTick) + Math.round(duration.beats * 4), gapU, measureU)) {
        rests.push({ ...r, before: i + 1 });
      }
    }
  }
  return { notes, rests, keySf, preferFlats, timeSig };
}

/** Choose treble or bass clef for a set of written pitches. */
export function chooseClef(writtenPitches, allowed = ['treble', 'bass']) {
  if (allowed.length === 1 || writtenPitches.length === 0) return allowed[0];
  const sorted = [...writtenPitches].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  return median < 60 && allowed.includes('bass') ? 'bass' : 'treble';
}
