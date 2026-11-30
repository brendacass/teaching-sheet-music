// Practice-session state machine: which note is expected, what was played,
// and whether to advance. No DOM dependencies.

/** Does a played pitch satisfy the target pitch (optionally in any octave)? */
export function pitchMatches(midi, target, ignoreOctave = false) {
  if (ignoreOctave) return ((midi - target) % 12 + 12) % 12 === 0;
  return midi === target;
}

export class PracticeSession {
  /**
   * @param {{sounding:number}[]} notes  notes in order; `sounding` is the pitch the player must produce
   */
  constructor(notes, { ignoreOctave = false } = {}) {
    this.notes = notes;
    this.ignoreOctave = ignoreOctave;
    this.restart();
  }

  restart() {
    this.index = 0;
    this.results = this.notes.map(() => ({ status: 'pending', attempts: 0 }));
    this.lastPlayed = null; // { midi, correct }
    this.mistakes = 0;
  }

  get done() { return this.index >= this.notes.length; }
  get expected() { return this.done ? null : this.notes[this.index]; }

  matches(midi, target) {
    return pitchMatches(midi, target, this.ignoreOctave);
  }

  /**
   * Register a played note onset.
   * @returns {'correct'|'wrong'|'done'}
   */
  play(midi) {
    if (this.done) return 'done';
    const target = this.expected.sounding;
    const correct = this.matches(midi, target);
    const result = this.results[this.index];
    result.attempts++;
    this.lastPlayed = { midi, correct, index: this.index };
    if (correct) {
      result.status = result.attempts === 1 ? 'correct' : 'corrected';
      this.index++;
      return 'correct';
    }
    this.mistakes++;
    return 'wrong';
  }

  /** Skip the current note without playing it. */
  skip() {
    if (this.done) return;
    this.results[this.index].status = 'skipped';
    this.lastPlayed = null;
    this.index++;
  }

  /** Step back to the previous note. */
  back() {
    if (this.index === 0) return;
    this.index--;
    this.results[this.index] = { status: 'pending', attempts: 0 };
    this.lastPlayed = null;
  }

  summary() {
    const count = (s) => this.results.filter((r) => r.status === s).length;
    return {
      total: this.notes.length,
      firstTry: count('correct'),
      corrected: count('corrected'),
      skipped: count('skipped'),
      mistakes: this.mistakes,
    };
  }
}

/**
 * Pick an octave shift (in octaves) that puts as many written notes as possible
 * inside the instrument's written range. Ties favour the smallest shift.
 */
export function autoOctaveShift(soundingPitches, instrument) {
  const [lo, hi] = instrument.range;
  let best = 0, bestCount = -1;
  for (const k of [0, 1, -1, 2, -2, 3, -3]) {
    const count = soundingPitches.filter((p) => {
      const w = p + 12 * k - instrument.writtenOffset;
      return w >= lo && w <= hi;
    }).length;
    if (count > bestCount) { best = k; bestCount = count; }
  }
  return best;
}
