// Backing-track playback: a small Web Audio synth plus a look-ahead scheduler.
//
// Everything is scheduled against the AudioContext clock, which is also the clock
// the play-along judge uses, so what you hear and what is scored cannot drift apart.

import { midiToFreq } from './music.js';

const TIMBRES = {
  piano:   { type: 'triangle', attack: 0.004, pluck: 1.4, cutoff: 0,    gain: 0.9 },
  bell:    { type: 'sine',     attack: 0.003, pluck: 1.8, cutoff: 0,    gain: 0.8 },
  guitar:  { type: 'triangle', attack: 0.004, pluck: 1.0, cutoff: 2500, gain: 0.9 },
  bass:    { type: 'triangle', attack: 0.006, pluck: 0.9, cutoff: 700,  gain: 1.1 },
  organ:   { type: 'square',   attack: 0.02,  release: 0.06, cutoff: 1800, gain: 0.45 },
  strings: { type: 'sawtooth', attack: 0.12,  release: 0.25, cutoff: 1400, gain: 0.35 },
  brass:   { type: 'sawtooth', attack: 0.05,  release: 0.1,  cutoff: 1800, gain: 0.4 },
  reed:    { type: 'square',   attack: 0.04,  release: 0.08, cutoff: 1500, gain: 0.35 },
  pipe:    { type: 'sine',     attack: 0.05,  release: 0.1,  cutoff: 0,    gain: 0.9 },
  lead:    { type: 'triangle', attack: 0.02,  release: 0.08, cutoff: 0,    gain: 0.8 },
  pad:     { type: 'sawtooth', attack: 0.3,   release: 0.5,  cutoff: 1000, gain: 0.3 },
};

// General MIDI family (program >> 3) -> timbre.
const FAMILY = [
  'piano', 'bell', 'organ', 'guitar', 'bass', 'strings', 'strings', 'brass',
  'reed', 'pipe', 'lead', 'pad', 'pad', 'bell', 'guitar', 'bell',
];

/** A synth voice roughly in character with a General MIDI program (piano when unknown). */
export function timbreFor(program) {
  return TIMBRES[FAMILY[(program ?? 0) >> 3]] || TIMBRES.piano;
}

export class Backing {
  /** @param {AudioContext} ac */
  constructor(ac) {
    this.ac = ac;
    this.active = new Set();
  }

  /**
   * @param {{
   *   events: {time:number, pitch:number, dur:number, velocity?:number, timbre:object}[],
   *   clicks: {time:number, accent:boolean}[],
   *   t0: number }} song  times are seconds from `t0`, an AudioContext time. Clicks may
   *   be negative (count-in); everything must be after `ac.currentTime` when t0 is applied.
   */
  start({ events, clicks, t0 }) {
    const ac = this.ac;
    this.out = ac.createGain();
    this.out.gain.value = 0.8;
    const limiter = ac.createDynamicsCompressor(); // dense chords shouldn't clip
    this.out.connect(limiter).connect(ac.destination);
    this.t0 = t0;
    this.queue = [
      ...events.map((e) => ({ ...e, kind: 'note' })),
      ...clicks.map((c) => ({ ...c, kind: 'click' })),
    ].sort((a, b) => a.time - b.time);
    this.next = 0;
    this.timer = setInterval(() => this.pump(), 25);
    this.pump();
  }

  /** Schedule everything that falls in the next 300 ms. */
  pump() {
    const ac = this.ac;
    const horizon = ac.currentTime + 0.3;
    while (this.next < this.queue.length && this.t0 + this.queue[this.next].time < horizon) {
      const e = this.queue[this.next++];
      const at = Math.max(this.t0 + e.time, ac.currentTime);
      if (e.kind === 'click') this.click(at, e.accent);
      else this.note(at, e);
    }
  }

  note(at, { pitch, dur, velocity = 90, timbre }) {
    const ac = this.ac;
    const osc = ac.createOscillator();
    osc.type = timbre.type;
    osc.frequency.value = midiToFreq(pitch);
    let src = osc;
    if (timbre.cutoff) {
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = timbre.cutoff;
      osc.connect(filter);
      src = filter;
    }
    const gain = ac.createGain();
    const peak = (velocity / 127) * 0.2 * timbre.gain;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(peak, at + timbre.attack);
    let end;
    if (timbre.pluck) { // struck or plucked: decays on its own, cut short if the note is brief
      end = at + Math.min(timbre.pluck, dur + 0.3);
      gain.gain.exponentialRampToValueAtTime(0.0001, end);
    } else { // sustained: held for the note's length, then released
      const off = at + Math.max(dur, timbre.attack);
      end = off + timbre.release;
      gain.gain.setValueAtTime(peak, off);
      gain.gain.linearRampToValueAtTime(0.0001, end);
    }
    src.connect(gain).connect(this.out);
    this.track(osc);
    osc.start(at);
    osc.stop(end + 0.05);
  }

  click(at, accent) {
    const ac = this.ac;
    const osc = ac.createOscillator();
    osc.type = 'square';
    osc.frequency.value = accent ? 1600 : 1100;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.linearRampToValueAtTime(0.18, at + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    osc.connect(gain).connect(this.out);
    this.track(osc);
    osc.start(at);
    osc.stop(at + 0.06);
  }

  track(osc) {
    this.active.add(osc);
    osc.onended = () => this.active.delete(osc);
  }

  /** Silence everything, including notes already handed to the audio thread. */
  stop() {
    clearInterval(this.timer);
    if (!this.out) return;
    const out = this.out;
    const active = [...this.active];
    out.gain.cancelScheduledValues(this.ac.currentTime);
    out.gain.setTargetAtTime(0, this.ac.currentTime, 0.02);
    setTimeout(() => {
      for (const o of active) { try { o.stop(); } catch { /* already stopped */ } }
      out.disconnect();
    }, 150);
    this.out = null;
    this.active = new Set();
  }
}
