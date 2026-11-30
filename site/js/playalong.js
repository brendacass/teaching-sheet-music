// Timed (play-along) practice session: the song runs on a clock and each played
// note is judged by pitch *and* by when it was played. No DOM dependencies.
//
// It exposes the same read interface as PracticeSession (index, results, expected,
// done, mistakes) so the staff and readout code can draw either kind.

import { pitchMatches } from './practice.js';

/** Window around each note's start, in seconds, in which a played note can count for it. */
export const WINDOW = { min: 0.08, max: 0.3, fractionOfGap: 0.4, onTimeFraction: 0.5 };

export class TimedSession {
  /**
   * @param {{sounding:number, start:number, dur:number}[]} notes  in order; start/dur in
   *        seconds on the session clock (0 = first beat of the song)
   */
  constructor(notes, { ignoreOctave = false } = {}) {
    this.notes = notes;
    this.ignoreOctave = ignoreOctave;
    // The window is a fraction of the gap to the nearest neighbour, so fast passages
    // get a tighter window and a note can never be claimed by a distant neighbour.
    this.tol = notes.map((n, i) => {
      const gaps = [];
      if (i > 0) gaps.push(n.start - notes[i - 1].start);
      if (i < notes.length - 1) gaps.push(notes[i + 1].start - n.start);
      const gap = gaps.length ? Math.min(...gaps) : Infinity;
      return Math.max(WINDOW.min, Math.min(WINDOW.max, WINDOW.fractionOfGap * gap));
    });
    this.restart();
  }

  restart() {
    this.results = this.notes.map(() => ({ status: 'pending', attempts: 0 }));
    this.mistakes = 0;
    this.extras = 0;
    this.version = 0; // bumps whenever anything drawn could have changed
    this.cursor = 0;
  }

  /** The first note that has not been resolved yet (the one to play next). */
  get index() {
    while (this.cursor < this.notes.length && this.results[this.cursor].status !== 'pending') this.cursor++;
    return this.cursor;
  }

  get done() { return this.index >= this.notes.length; }
  get expected() { return this.done ? null : this.notes[this.index]; }

  /** Close the window of every note whose time has passed: unplayed -> missed, misplayed -> wrong. */
  update(now) {
    for (let i = this.index; i < this.notes.length; i++) {
      const note = this.notes[i];
      if (note.start >= now) break; // a window can only close after the note's start
      const r = this.results[i];
      if (r.status === 'pending' && now > note.start + this.tol[i]) {
        r.status = r.attempts ? 'wrong' : 'missed';
        this.version++;
      }
    }
  }

  /**
   * Register a played note onset at time `now` (seconds on the session clock,
   * already corrected for input latency).
   * @returns {{result:'correct'|'wrong'|'extra', index?:number, offset?:number, timing?:string}}
   */
  play(midi, now) {
    this.update(now);
    let nearest = null, nearestMatch = null;
    for (let i = this.index; i < this.notes.length; i++) {
      const note = this.notes[i];
      if (note.start - WINDOW.max > now) break;
      if (this.results[i].status !== 'pending') continue;
      const offset = now - note.start;
      if (Math.abs(offset) > this.tol[i]) continue;
      if (!nearest || Math.abs(offset) < Math.abs(nearest.offset)) nearest = { index: i, offset };
      if (pitchMatches(midi, note.sounding, this.ignoreOctave)
          && (!nearestMatch || Math.abs(offset) < Math.abs(nearestMatch.offset))) {
        nearestMatch = { index: i, offset };
      }
    }
    this.version++;
    if (nearestMatch) {
      const { index, offset } = nearestMatch;
      const r = this.results[index];
      r.attempts++;
      r.status = 'correct';
      r.offset = offset;
      r.timing = Math.abs(offset) <= this.tol[index] * WINDOW.onTimeFraction ? 'on time' : offset < 0 ? 'early' : 'late';
      return { result: 'correct', index, offset, timing: r.timing };
    }
    if (nearest) {
      this.results[nearest.index].attempts++;
      this.mistakes++;
      return { result: 'wrong', index: nearest.index, offset: nearest.offset };
    }
    this.extras++; // played while no note was due
    return { result: 'extra' };
  }

  summary() {
    const count = (s) => this.results.filter((r) => r.status === s).length;
    const timing = (t) => this.results.filter((r) => r.status === 'correct' && r.timing === t).length;
    return {
      total: this.notes.length,
      correct: count('correct'),
      onTime: timing('on time'),
      early: timing('early'),
      late: timing('late'),
      wrong: count('wrong'),
      missed: count('missed'),
      extras: this.extras,
    };
  }
}
