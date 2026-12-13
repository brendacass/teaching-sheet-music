// Practice-session state machine: which note is expected, what was played,
// and whether to advance. No DOM dependencies.

/** Does a played pitch satisfy the target pitch (optionally in any octave)? */
export function pitchMatches(midi, target, ignoreOctave = false) {
  if (ignoreOctave) return ((midi - target) % 12 + 12) % 12 === 0;
  return midi === target;
}

/**
 * The pitches a player must produce for a note: the whole chord, or just its top
 * pitch when `topOnly` (a microphone hears one note at a time).
 * @param {{sounding:number, pitches?:number[]}} note
 */
export function chordTargets(note, topOnly = false) {
  return topOnly || !note.pitches || note.pitches.length < 2 ? [note.sounding] : note.pitches;
}

export class PracticeSession {
  /**
   * @param {{sounding:number, pitches?:number[]}[]} notes  notes in order; `sounding` is the pitch
   *        the player must produce, or, for a chord, `pitches` are all of them (in any order)
   */
  constructor(notes, { ignoreOctave = false, topOnly = false } = {}) {
    this.notes = notes;
    this.ignoreOctave = ignoreOctave;
    this.topOnly = topOnly; // judge chords on their top pitch alone
    this.restart();
  }

  restart() {
    this.index = 0;
    this.results = this.notes.map(() => ({ status: 'pending', attempts: 0, wrongs: 0 }));
    this.got = new Set(); // chord pitches of the current note already played
    this.lastPlayed = null; // { midi, correct }
    this.mistakes = 0;
  }

  /** What the player has to produce for the current note. */
  get targets() { return this.done ? [] : chordTargets(this.expected, this.topOnly); }
  /** Chord pitches of the current note already played. */
  get gotPitches() { return [...this.got]; }
  /** Chord pitches of the current note still to play. */
  get remaining() { return this.targets.filter((t) => !this.got.has(t)); }

  get done() { return this.index >= this.notes.length; }
  get expected() { return this.done ? null : this.notes[this.index]; }

  matches(midi, target) {
    return pitchMatches(midi, target, this.ignoreOctave);
  }

  /**
   * Register a played note onset. A chord is complete once each of its pitches has
   * been played, in any order; the session only moves on then.
   * @returns {'correct'|'partial'|'wrong'|'done'} `partial`: a chord pitch was right but more are to come
   */
  play(midi) {
    if (this.done) return 'done';
    const hit = this.remaining.find((t) => this.matches(midi, t));
    const result = this.results[this.index];
    result.attempts++;
    this.lastPlayed = { midi, correct: hit !== undefined, index: this.index };
    if (hit === undefined) {
      result.wrongs++;
      this.mistakes++;
      return 'wrong';
    }
    this.got.add(hit);
    if (this.remaining.length) return 'partial';
    result.status = result.wrongs === 0 ? 'correct' : 'corrected';
    this.index++;
    this.got = new Set();
    return 'correct';
  }

  /** Skip the current note without playing it. */
  skip() {
    if (this.done) return;
    this.results[this.index].status = 'skipped';
    this.lastPlayed = null;
    this.got = new Set();
    this.index++;
  }

  /** Step back to the previous note. */
  back() {
    if (this.index === 0) return;
    this.index--;
    this.results[this.index] = { status: 'pending', attempts: 0, wrongs: 0 };
    this.got = new Set();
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
