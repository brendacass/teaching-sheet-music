// Monophonic pitch detection (YIN) and onset tracking. No DOM dependencies.

/**
 * Detect the fundamental frequency of a buffer using the YIN algorithm.
 * @param {Float32Array} buf
 * @param {number} sampleRate
 * `freq` is set only when the signal is loud and periodic enough to trust.
 * `rawFreq` is the best guess regardless (useful for diagnostics), and
 * `clarity` (0..1) says how periodic the signal is.
 * @returns {{ freq: number|null, rawFreq: number|null, clarity: number, rms: number }}
 */
export function detectPitch(buf, sampleRate, opts = {}) {
  const { threshold = 0.15, minFreq = 60, maxFreq = 2500, minRms = 0.004 } = opts;
  const n = buf.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
  const rms = Math.sqrt(sum / n);
  const none = { freq: null, rawFreq: null, clarity: 0, rms };
  if (rms < 0.0005) return none; // effectively silent; skip the work

  const maxTau = Math.min(Math.floor(sampleRate / minFreq), Math.floor(n / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const w = n - maxTau;
  const d = new Float32Array(maxTau + 1);

  // Difference function and cumulative-mean-normalised difference.
  for (let tau = 1; tau <= maxTau; tau++) {
    let s = 0;
    for (let i = 0; i < w; i++) {
      const diff = buf[i] - buf[i + tau];
      s += diff * diff;
    }
    d[tau] = s;
  }
  d[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= maxTau; tau++) {
    running += d[tau];
    d[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }

  // First dip below threshold, then walk to its local minimum.
  // If nothing dips that low, fall back to the global minimum as a raw guess.
  let tau = -1;
  for (let t = minTau; t <= maxTau; t++) {
    if (d[t] < threshold) {
      while (t + 1 <= maxTau && d[t + 1] < d[t]) t++;
      tau = t;
      break;
    }
  }
  const confident = tau !== -1;
  if (!confident) {
    tau = minTau;
    for (let t = minTau + 1; t <= maxTau; t++) if (d[t] < d[tau]) tau = t;
  }

  // Parabolic interpolation for sub-sample accuracy.
  let better = tau;
  if (tau > 1 && tau < maxTau) {
    const a = d[tau - 1], b = d[tau], c = d[tau + 1];
    const denom = a + c - 2 * b;
    if (denom !== 0) better = tau + (a - c) / (2 * denom);
  }
  const rawFreq = sampleRate / better;
  const clarity = Math.max(0, 1 - d[tau]);
  return { freq: confident && rms >= minRms ? rawFreq : null, rawFreq, clarity, rms };
}

/**
 * Turns a noisy per-frame stream of MIDI numbers into discrete onsets.
 * A note must persist for `stableFrames` frames before it counts. A repeated
 * note counts again after silence, or after its level dips and rises again
 * (a re-articulation such as tonguing or re-striking a key).
 */
export class NoteTracker {
  constructor({ stableFrames = 3, releaseFrames = 3 } = {}) {
    this.stableFrames = stableFrames;
    this.releaseFrames = releaseFrames;
    this.reset();
  }

  reset() {
    this.candidate = null;
    this.candidateCount = 0;
    this.silenceCount = 0;
    this.active = null; // currently sounding stable note
    this.peakRms = 0;
    this.dipped = false;
  }

  /**
   * @param {number|null} midi  rounded MIDI number for this frame, or null for silence
   * @param {number} rms        frame level
   * @returns {{type:'onset', midi:number}|{type:'release'}|null}
   */
  update(midi, rms = 0) {
    if (midi === null) {
      this.candidate = null;
      this.candidateCount = 0;
      if (this.active !== null && ++this.silenceCount >= this.releaseFrames) {
        this.active = null;
        return { type: 'release' };
      }
      return null;
    }
    this.silenceCount = 0;

    if (midi === this.active) {
      // Re-articulation of the same pitch.
      if (rms > this.peakRms) this.peakRms = rms;
      if (rms < this.peakRms * 0.45) this.dipped = true;
      else if (this.dipped && rms > this.peakRms * 0.8) {
        this.dipped = false;
        this.peakRms = rms;
        return { type: 'onset', midi };
      }
      this.candidate = null;
      this.candidateCount = 0;
      return null;
    }

    if (midi === this.candidate) this.candidateCount++;
    else { this.candidate = midi; this.candidateCount = 1; }

    if (this.candidateCount >= this.stableFrames) {
      this.active = midi;
      this.peakRms = rms;
      this.dipped = false;
      this.candidate = null;
      this.candidateCount = 0;
      return { type: 'onset', midi };
    }
    return null;
  }
}
