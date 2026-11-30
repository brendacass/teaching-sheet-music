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

// Guitar open strings (sounding pitch), low E to high E. Guitar is written an octave higher.
export const GUITAR_STRINGS = [
  { name: 'E', midi: 40 }, { name: 'A', midi: 45 }, { name: 'D', midi: 50 },
  { name: 'G', midi: 55 }, { name: 'B', midi: 59 }, { name: 'e', midi: 64 },
];
const GUITAR_MAX_FRET = 15;

/** All (string, fret) positions for a sounding pitch, lowest fret first. */
export function guitarPositions(sounding) {
  const out = [];
  GUITAR_STRINGS.forEach((s, string) => {
    const fret = sounding - s.midi;
    if (fret >= 0 && fret <= GUITAR_MAX_FRET) out.push({ string, fret });
  });
  return out.sort((a, b) => a.fret - b.fret || b.string - a.string);
}

export const INSTRUMENTS = {
  piano: {
    id: 'piano',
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
  guitar: {
    id: 'guitar',
    name: 'Guitar (standard tuning)',
    writtenOffset: -12,
    range: [52, 88],
    clefs: ['treble'],
    fingering: (written) => {
      const positions = guitarPositions(written - 12);
      return positions.length ? { kind: 'guitar', positions } : null;
    },
  },
};
