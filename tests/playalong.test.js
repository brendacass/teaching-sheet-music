import test from 'node:test';
import assert from 'node:assert/strict';
import { tempoMap, beatTicks } from '../site/js/timing.js';
import { TimedSession, WINDOW } from '../site/js/playalong.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

test('tempoMap: default 120 bpm, a fixed tempo, and a mid-song change', () => {
  near(tempoMap([], 480).tickToSeconds(480), 0.5); // MIDI default is 120 bpm
  near(tempoMap([{ tick: 0, usPerQuarter: 600000 }], 480).tickToSeconds(960), 1.2); // 100 bpm
  const tm = tempoMap([{ tick: 0, usPerQuarter: 500000 }, { tick: 480, usPerQuarter: 1000000 }], 480);
  near(tm.tickToSeconds(480), 0.5);
  near(tm.tickToSeconds(960), 1.5); // second quarter at half speed
  near(tm.tickToSeconds(1200), 2.0);
});

test('beatTicks follows the time signature and accents the downbeat', () => {
  assert.deepEqual(beatTicks(1920, 480, { num: 4, den: 4 }).map((b) => [b.tick, b.accent]),
    [[0, true], [480, false], [960, false], [1440, false]]);
  // 6/8: beats are eighth notes, accent every six
  const six = beatTicks(1440, 480, { num: 6, den: 8 });
  assert.equal(six.length, 6);
  assert.deepEqual(six.map((b) => b.accent), [true, false, false, false, false, false]);
});

// A steady quarter-note line at 100 bpm: C D E F, one note per 0.6 s.
const line = () => [60, 62, 64, 65].map((sounding, i) => ({ sounding, start: i * 0.6, dur: 0.6 }));

test('a right note near its time is correct and its timing is classified', () => {
  const s = new TimedSession(line());
  assert.equal(s.play(60, 0.01).timing, 'on time');
  const early = s.play(62, 0.6 - 0.2);
  assert.equal(early.result, 'correct');
  assert.equal(early.timing, 'early');
  assert.equal(s.play(64, 1.2 + 0.2).timing, 'late');
  assert.equal(s.index, 3);
  assert.deepEqual(s.results.map((r) => r.status), ['correct', 'correct', 'correct', 'pending']);
});

test('windows scale with the gap to the nearest neighbour, within a floor and a cap', () => {
  near(new TimedSession(line()).tol[1], 0.24); // 0.4 x 0.6 s
  const slow = new TimedSession([60, 62].map((sounding, i) => ({ sounding, start: i * 2, dur: 2 })));
  assert.equal(slow.tol[0], WINDOW.max); // 0.4 x 2 s is capped
  const fast = new TimedSession([60, 62, 64].map((sounding, i) => ({ sounding, start: i * 0.1, dur: 0.1 })));
  assert.equal(fast.tol[1], WINDOW.min); // 0.4 x 0.1 s is below the floor
});

test('notes that nobody plays are missed once their window closes', () => {
  const s = new TimedSession(line());
  s.update(0.2); // inside note 0's window (0.24 s): still pending
  assert.equal(s.results[0].status, 'pending');
  s.update(0.7); // past note 0's window, still inside note 1's (0.6 +/- 0.24)
  assert.equal(s.results[0].status, 'missed');
  assert.equal(s.results[1].status, 'pending');
  assert.equal(s.index, 1);
  s.update(10);
  assert.deepEqual(s.results.map((r) => r.status), ['missed', 'missed', 'missed', 'missed']);
  assert.ok(s.done);
});

test('a wrong pitch inside the window counts as a mistake and the note stays open for a retry', () => {
  const s = new TimedSession(line());
  const r = s.play(61, 0.05);
  assert.deepEqual([r.result, r.index], ['wrong', 0]);
  assert.equal(s.mistakes, 1);
  assert.equal(s.results[0].status, 'pending');
  assert.equal(s.play(60, 0.15).result, 'correct'); // retried in time
  // ...but if it is never corrected, it ends as wrong rather than missed
  const t = new TimedSession(line());
  t.play(61, 0.05);
  t.update(5);
  assert.equal(t.results[0].status, 'wrong');
  assert.equal(t.results[1].status, 'missed');
});

test('where windows overlap (fast notes), a played note is credited to the one whose pitch matches', () => {
  // Notes 0.1 s apart get the 0.08 s minimum window, so windows overlap.
  const s = new TimedSession([60, 62, 64].map((sounding, i) => ({ sounding, start: i * 0.1, dur: 0.1 })));
  // At 0.06 s note 1 (62) is nearer in time, but the player played 60: that is note 0, a little late.
  const r = s.play(60, 0.06);
  assert.deepEqual([r.result, r.index, r.timing], ['correct', 0, 'late']);
  assert.equal(s.results[1].status, 'pending');
  assert.equal(s.mistakes, 0);
  // Nothing matching in range: the mistake goes to the nearest note in time.
  const t = new TimedSession([60, 62, 64].map((sounding, i) => ({ sounding, start: i * 0.1, dur: 0.1 })));
  assert.deepEqual([t.play(70, 0.06).result, t.play(70, 0.06).index], ['wrong', 1]);
});

test('skipping a note and playing the next one in time leaves the skipped note missed', () => {
  const s = new TimedSession(line());
  const r = s.play(62, 0.6); // note 0 was never played
  assert.deepEqual([r.result, r.index, r.timing], ['correct', 1, 'on time']);
  assert.equal(s.results[0].status, 'missed');
  assert.equal(s.index, 2);
});

test('playing when no note is due is an extra note, not a mistake on a neighbour', () => {
  const s = new TimedSession([{ sounding: 60, start: 0, dur: 0.5 }, { sounding: 62, start: 3, dur: 0.5 }]);
  assert.equal(s.play(60, 1.5).result, 'extra'); // mid-rest: neither note is due
  assert.equal(s.extras, 1);
  assert.equal(s.mistakes, 0);
  assert.equal(s.results[1].status, 'pending'); // the upcoming note is unaffected
  assert.equal(s.summary().extras, 1);
});

test('ignoreOctave accepts the right pitch class in another octave', () => {
  const s = new TimedSession(line(), { ignoreOctave: true });
  assert.equal(s.play(72, 0).result, 'correct');
  assert.equal(new TimedSession(line()).play(72, 0).result, 'wrong');
});

test('version changes whenever the drawn state can have changed; restart resets', () => {
  const s = new TimedSession(line());
  const v0 = s.version;
  s.update(0.1);
  assert.equal(s.version, v0, 'nothing happened yet');
  s.play(60, 0);
  assert.ok(s.version > v0);
  s.update(100);
  const sum = s.summary();
  assert.deepEqual([sum.total, sum.correct, sum.onTime, sum.missed], [4, 1, 1, 3]);
  s.restart();
  assert.equal(s.index, 0);
  assert.equal(s.summary().missed, 0);
});

// A quarter-note chord on beat 1 (C E G), then a single note.
const chordLine = () => [
  { sounding: 67, pitches: [60, 64, 67], start: 0, dur: 0.6 },
  { sounding: 62, start: 0.6, dur: 0.6 },
];

test('a chord is correct once every pitch is played inside its window', () => {
  const s = new TimedSession(chordLine());
  assert.deepEqual(s.play(64, 0.00), { result: 'partial', index: 0, offset: 0 });
  assert.equal(s.results[0].status, 'pending');
  assert.deepEqual(s.gotPitches, [64]);
  assert.equal(s.play(60, 0.02).result, 'partial');
  const last = s.play(67, 0.04);
  assert.equal(last.result, 'correct');
  assert.equal(last.timing, 'on time');
  near(last.offset, 0.02); // the average of 0, 0.02 and 0.04
  assert.equal(s.index, 1);
  assert.equal(s.mistakes, 0);
});

test('a chord with a pitch missing when its window closes is marked wrong', () => {
  const s = new TimedSession(chordLine());
  s.play(60, 0);
  s.play(64, 0.01);
  s.update(0.6 + 1); // window long closed
  assert.equal(s.results[0].status, 'wrong');
  assert.equal(s.summary().wrong, 1);
});

test('a wrong pitch against a chord is a mistake and the right ones still count', () => {
  const s = new TimedSession(chordLine());
  assert.equal(s.play(61, 0).result, 'wrong');
  assert.equal(s.mistakes, 1);
  assert.equal(s.play(60, 0.01).result, 'partial');
  assert.deepEqual(s.remaining(0), [64, 67]);
});

test('top-only judging asks a chord for its top pitch alone', () => {
  const s = new TimedSession(chordLine(), { topOnly: true });
  assert.deepEqual(s.targets(0), [67]);
  assert.equal(s.play(67, 0).result, 'correct');
});
