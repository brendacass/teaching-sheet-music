import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPitch, NoteTracker } from '../site/js/pitch.js';

const SR = 44100;
function tone(freq, harmonics = [1], n = 2048) {
  const buf = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    harmonics.forEach((amp, h) => { buf[i] += amp * 0.3 * Math.sin((2 * Math.PI * freq * (h + 1) * i) / SR); });
  }
  return buf;
}

test('detects pure tones across the range', () => {
  for (const f of [82.41, 196, 440, 987.77, 2093]) {
    const { freq } = detectPitch(tone(f), SR);
    assert.ok(Math.abs(1200 * Math.log2(freq / f)) < 10, `${f} -> ${freq}`);
  }
});

test('finds the fundamental of a harmonic-rich tone (no octave error)', () => {
  const { freq } = detectPitch(tone(220, [0.4, 1, 0.7, 0.5, 0.3]), SR);
  assert.ok(Math.abs(freq - 220) < 2, `got ${freq}`);
});

test('silence and noise give no pitch', () => {
  assert.equal(detectPitch(new Float32Array(2048), SR).freq, null);
  let seed = 1;
  const noise = new Float32Array(2048).map(() => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.5; });
  assert.equal(detectPitch(noise, SR).freq, null);
});

test('tracker needs stable frames and re-articulation for repeated notes', () => {
  const t = new NoteTracker({ stableFrames: 3, releaseFrames: 2 });
  const feed = (seq) => seq.map(([m, r]) => t.update(m, r)).filter(Boolean);
  assert.deepEqual(feed([[60, 0.2], [61, 0.2], [60, 0.2], [60, 0.2], [60, 0.2]]), [{ type: 'onset', midi: 60 }]);
  assert.deepEqual(feed([[60, 0.2], [60, 0.2]]), []); // sustained: no new onset
  assert.deepEqual(feed([[60, 0.05], [60, 0.2]]), [{ type: 'onset', midi: 60 }]); // dip then rise
  assert.deepEqual(feed([[null, 0], [null, 0]]), [{ type: 'release' }]);
  assert.deepEqual(feed([[60, 0.2], [60, 0.2], [60, 0.2]]), [{ type: 'onset', midi: 60 }]);
});
