import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNotation } from '../site/js/music.js';
import { renderStaff } from '../site/js/staff.js';

const q = 480;
const draw = (melody, state = {}) => {
  const notation = buildNotation(melody, { ppq: q, timeSig: { num: 4, den: 4 }, keySf: 0 });
  const { svg } = renderStaff(notation, { clef: 'treble', current: 99, results: [], played: null, ...state });
  return svg;
};
const count = (svg, re) => (svg.match(re) || []).length;

test('a chord draws a head per pitch but only one stem', () => {
  const svg = draw([{ pitch: 67, pitches: [60, 64, 67], startTick: 0, durTicks: q }]);
  assert.equal(count(svg, /<ellipse/g), 3);
  assert.equal(count(svg, /class="stem /g), 1);
});

test('a plain note is drawn as before: one head, one stem', () => {
  const svg = draw([{ pitch: 64, startTick: 0, durTicks: q }]);
  assert.equal(count(svg, /<ellipse/g), 1);
  assert.equal(count(svg, /class="stem /g), 1);
});

test('heads a step apart sit on opposite sides of the stem; a third apart share a side', () => {
  const xs = (svg) => [...svg.matchAll(/<ellipse[^>]*cx="([\d.]+)"/g)].map((m) => Number(m[1]));
  const second = xs(draw([{ pitch: 62, pitches: [60, 62], startTick: 0, durTicks: q }]));
  assert.equal(second.length, 2);
  assert.ok(Math.abs(second[0] - second[1]) > 10);
  const third = xs(draw([{ pitch: 64, pitches: [60, 64], startTick: 0, durTicks: q }]));
  assert.equal(third[0], third[1]);
});

test('a chord with two sharps stacks them in separate columns when they would collide', () => {
  const svg = draw([{ pitch: 70, pitches: [61, 63, 66, 70], startTick: 0, durTicks: q }]);
  const xs = [...svg.matchAll(/<text class="accidental[^>]*x="([\d.-]+)"/g)].map((m) => Number(m[1]));
  assert.ok(xs.length >= 3);
  assert.ok(new Set(xs).size > 1);
});

test('wide chords get ledger lines at both ends; played chord pitches are marked', () => {
  const svg = draw([{ pitch: 84, pitches: [48, 84], startTick: 0, durTicks: q }], { current: 0, got: [48] });
  assert.ok(count(svg, /class="ledger"/g) > 4);
  assert.equal(count(svg, /class="got /g), 1);
});
