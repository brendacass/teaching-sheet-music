// Instrument definitions: transposition, range, and fingering lookup.
// Pitches are MIDI numbers. "Written" is what appears on the staff;
// sounding = written + writtenOffset.

// Soprano recorder, baroque (English) fingering, written pitch (sounds an octave higher).
// Holes: [thumb, 1, 2, 3, 4, 5, 6, 7]  (1-3 left hand, 4-7 right hand; 6 and 7 are double holes)
// 1 = closed, 0 = open, 0.5 = half (half-thumb, or only the larger of a double hole covered).
const RECORDER = {
  60: [1, 1, 1, 1, 1, 1, 1, 1],   // C4
  61: [1, 1, 1, 1, 1, 1, 1, 0.5], // C#4
  62: [1, 1, 1, 1, 1, 1, 1, 0],   // D4
  63: [1, 1, 1, 1, 1, 1, 0.5, 0], // D#4
  64: [1, 1, 1, 1, 1, 1, 0, 0],   // E4
  65: [1, 1, 1, 1, 1, 0, 1, 1],   // F4
  66: [1, 1, 1, 1, 0, 1, 1, 0],   // F#4
  67: [1, 1, 1, 1, 0, 0, 0, 0],   // G4
  68: [1, 1, 1, 0, 1, 1, 0, 0],   // G#4
  69: [1, 1, 1, 0, 0, 0, 0, 0],   // A4
  70: [1, 1, 0, 1, 1, 0, 0, 0],   // A#4
  71: [1, 1, 0, 0, 0, 0, 0, 0],   // B4
  72: [1, 0, 1, 0, 0, 0, 0, 0],   // C5
  73: [0, 1, 1, 0, 0, 0, 0, 0],   // C#5
  74: [0, 0, 1, 0, 0, 0, 0, 0],   // D5
  75: [0, 0, 1, 1, 1, 1, 1, 0],   // D#5
  76: [0.5, 1, 1, 1, 1, 1, 0, 0], // E5
  77: [0.5, 1, 1, 1, 1, 0, 1, 0], // F5
  78: [0.5, 1, 1, 1, 0, 1, 0, 0], // F#5
  79: [0.5, 1, 1, 1, 0, 0, 0, 0], // G5
  80: [0.5, 1, 1, 0, 1, 0, 0, 0], // G#5
  81: [0.5, 1, 1, 0, 0, 0, 0, 0], // A5
  82: [0.5, 1, 0, 1, 1, 1, 0, 0], // A#5
  83: [0.5, 1, 1, 0, 1, 1, 0, 0], // B5
  84: [0.5, 1, 0, 0, 1, 1, 0, 0], // C6
  85: [0.5, 1, 0, 1, 1, 0, 1, 1], // C#6
  86: [0.5, 1, 0, 1, 1, 0, 1, 0], // D6
};

// B-flat trumpet, written pitch (sounds a major second lower). Valves pressed.
const TRUMPET = {
  54: [1, 2, 3], 55: [1, 3], 56: [2, 3], 57: [1, 2], 58: [1], 59: [2],
  60: [], 61: [1, 2, 3], 62: [1, 3], 63: [2, 3], 64: [1, 2], 65: [1], 66: [2],
  67: [], 68: [2, 3], 69: [1, 2], 70: [1], 71: [2],
  72: [], 73: [1, 2], 74: [1], 75: [2], 76: [], 77: [1], 78: [2],
  79: [], 80: [2, 3], 81: [1, 2], 82: [1], 83: [2], 84: [],
};

// B-flat clarinet, Boehm ("French") system, written pitch (sounds a major second lower).
// Key names:
//   T = left thumb hole, R = register key, A = A key, Gs = G# key (throat keys)
//   1 2 3 = left-hand holes, CsGs = C#/G# sliver key (left hand)
//   4 5 6 = right-hand holes, EbBb = E-flat/B-flat side key (right hand)
//   LE / LF / LFs = left little-finger E/B, F/C, F#/C# keys
//   RAb = right little-finger A-flat/E-flat key
// The clarion register (B4-C6) is the chalumeau fingering a twelfth lower plus R.
const CHALUMEAU = {
  52: ['T', '1', '2', '3', '4', '5', '6', 'LE'],  // E3
  53: ['T', '1', '2', '3', '4', '5', '6', 'LF'],  // F3
  54: ['T', '1', '2', '3', '4', '5', '6', 'LFs'], // F#3
  55: ['T', '1', '2', '3', '4', '5', '6'],        // G3
  56: ['T', '1', '2', '3', '4', '5', '6', 'RAb'], // G#3
  57: ['T', '1', '2', '3', '4', '5'],             // A3
  58: ['T', '1', '2', '3', '4'],                  // A#3
  59: ['T', '1', '2', '3', '5'],                  // B3 (fork)
  60: ['T', '1', '2', '3'],                       // C4
  61: ['T', '1', '2', '3', 'CsGs'],               // C#4
  62: ['T', '1', '2'],                            // D4
  63: ['T', '1', 'EbBb'],                         // D#4
  64: ['T', '1'],                                 // E4
  65: ['T'],                                      // F4
};
const CLARINET = {
  ...CHALUMEAU,
  66: ['1'],          // F#4
  67: [],             // G4 (open G)
  68: ['Gs'],         // G#4
  69: ['A'],          // A4
  70: ['A', 'R'],     // A#4 (throat B-flat)
};
for (const [w, keys] of Object.entries(CHALUMEAU)) {
  CLARINET[Number(w) + 19] = ['R', ...keys]; // B4 .. C6
}

export const CLARINET_KEY_NAMES = {
  T: 'thumb hole', R: 'register key', A: 'A key', Gs: 'G♯ key',
  CsGs: 'C♯/G♯ sliver key', EbBb: 'E♭/B♭ side key',
  LE: 'left pinky E/B key', LF: 'left pinky F/C key', LFs: 'left pinky F♯/C♯ key',
  RAb: 'right pinky A♭/E♭ key',
};

// Fretted instruments. Strings are listed from the bottom line of tab to the top
// (lowest-pitched course first). `midi` is the open string's sounding pitch;
// `startFret` > 0 marks a short string that begins partway up the neck (banjo 5th string).
// Both guitar and banjo are written an octave above sounding pitch.
export const GUITAR_STRINGS = [
  { label: 'E', name: 'low E', midi: 40 }, { label: 'A', name: 'A', midi: 45 },
  { label: 'D', name: 'D', midi: 50 }, { label: 'G', name: 'G', midi: 55 },
  { label: 'B', name: 'B', midi: 59 }, { label: 'e', name: 'high e', midi: 64 },
];
// 5-string banjo, open G tuning (gDGBD).
export const BANJO_STRINGS = [
  { label: '5 g', name: '5th (g)', midi: 67, startFret: 5 },
  { label: '4 D', name: '4th (D)', midi: 50 },
  { label: '3 G', name: '3rd (G)', midi: 55 },
  { label: '2 B', name: '2nd (B)', midi: 59 },
  { label: '1 D', name: '1st (D)', midi: 62 },
];
const MAX_FRET = 15;

/**
 * All positions for a sounding pitch, easiest first (open strings, then lowest fret;
 * ties go to the higher string). Frets are numbered from the nut, so the banjo's
 * open 5th string is { fret: 5, open: true }.
 */
export function frettedPositions(strings, sounding) {
  const out = [];
  strings.forEach((s, string) => {
    const start = s.startFret || 0;
    const fret = sounding - s.midi + start;
    if (fret >= start && fret <= MAX_FRET) out.push({ string, fret, open: fret === start });
  });
  const cost = (p) => (p.open ? 0 : p.fret);
  return out.sort((a, b) => cost(a) - cost(b) || b.string - a.string);
}

export const guitarPositions = (sounding) => frettedPositions(GUITAR_STRINGS, sounding);

/**
 * Choose a position for each pitch of a chord on a fretted instrument, one pitch
 * per string and a hand-sized stretch of frets. Returns, for each entry of
 * `positionLists` (the output of `frettedPositions` for one pitch), its chosen
 * position, or null where the pitch cannot be fitted in.
 */
export function frettedChord(positionLists) {
  const lists = positionLists.slice(0, 6).map((l) => l.slice(0, 5));
  let best = null;
  const choice = [];
  const visit = (i, used, cost) => {
    if (best && cost >= best.cost) return;
    if (i === lists.length) {
      const frets = choice.filter((p) => p && !p.open).map((p) => p.fret);
      const span = frets.length ? Math.max(...frets) - Math.min(...frets) : 0;
      const total = cost + span * 2 + (span > 4 ? 50 : 0);
      if (!best || total < best.cost) best = { cost: total, choice: [...choice] };
      return;
    }
    lists[i].forEach((p, rank) => {
      if (used.has(p.string)) return;
      choice[i] = p;
      used.add(p.string);
      visit(i + 1, used, cost + rank);
      used.delete(p.string);
    });
    choice[i] = null; // leave this pitch out
    visit(i + 1, used, cost + 1000);
  };
  visit(0, new Set(), 0);
  const out = best ? best.choice : lists.map(() => null);
  while (out.length < positionLists.length) out.push(null);
  return out;
}

export const INSTRUMENTS = {
  piano: {
    id: 'piano',
    polyphonic: true,
    name: 'Piano / keyboard',
    writtenOffset: 0,
    range: [21, 108],
    clefs: ['treble', 'bass'],
    fingering: (written) => ({ kind: 'piano', key: written }),
  },
  recorder: {
    id: 'recorder',
    name: 'Soprano recorder (baroque)',
    writtenOffset: 12,
    range: [60, 86],
    clefs: ['treble'],
    fingering: (written) => (RECORDER[written] ? { kind: 'recorder', holes: RECORDER[written] } : null),
  },
  trumpet: {
    id: 'trumpet',
    name: 'Trumpet in B♭',
    writtenOffset: -2,
    range: [54, 84],
    clefs: ['treble'],
    fingering: (written) => (TRUMPET[written] ? { kind: 'trumpet', valves: TRUMPET[written] } : null),
  },
  clarinet: {
    id: 'clarinet',
    name: 'Clarinet in B♭ (Boehm / French)',
    writtenOffset: -2,
    range: [52, 84],
    clefs: ['treble'],
    fingering: (written) => (CLARINET[written] ? { kind: 'clarinet', keys: CLARINET[written] } : null),
  },
  guitar: {
    id: 'guitar',
    polyphonic: true,
    name: 'Guitar (standard tuning)',
    writtenOffset: -12,
    range: [52, 88],
    clefs: ['treble'],
    fingering: (written) => {
      const positions = guitarPositions(written - 12);
      return positions.length ? { kind: 'fretted', strings: GUITAR_STRINGS, positions } : null;
    },
  },
  banjo: {
    id: 'banjo',
    polyphonic: true,
    name: 'Banjo (5-string, open G)',
    writtenOffset: -12,
    range: [62, 89],
    clefs: ['treble'],
    fingering: (written) => {
      const positions = frettedPositions(BANJO_STRINGS, written - 12);
      return positions.length ? { kind: 'fretted', strings: BANJO_STRINGS, positions } : null;
    },
  },
};

/**
 * Fingering for everything that sounds at once. A single pitch, or an instrument
 * that plays one note at a time, gets its normal chart (the top pitch, for a chord).
 * @param inst     an entry of INSTRUMENTS
 * @param written  written pitches, low to high
 */
export function chordFingering(inst, written) {
  const top = inst.fingering(written[written.length - 1]);
  if (written.length < 2 || !inst.polyphonic || !top) return top;
  const all = written.map((w) => inst.fingering(w));
  if (top.kind === 'piano') return { ...top, keys: all.map((f) => f.key) };
  if (top.kind === 'fretted') {
    const chord = frettedChord(all.map((f) => (f ? f.positions : [])));
    return { ...top, chord, pitches: written, missing: written.filter((_, i) => !chord[i]) };
  }
  return top;
}
