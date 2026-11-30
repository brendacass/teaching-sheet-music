import test from 'node:test';
import assert from 'node:assert/strict';
import { PracticeSession, autoOctaveShift } from '../site/js/practice.js';
import { INSTRUMENTS, guitarPositions } from '../site/js/instruments.js';

test('session advances only on the right note', () => {
  const s = new PracticeSession([{ sounding: 60 }, { sounding: 64 }]);
  assert.equal(s.play(62), 'wrong');
  assert.equal(s.index, 0);
  assert.equal(s.play(60), 'correct');
  assert.equal(s.play(64), 'correct');
  assert.ok(s.done);
  assert.deepEqual(s.summary(), { total: 2, firstTry: 1, corrected: 1, skipped: 0, mistakes: 1 });
});

test('ignore-octave mode accepts the same pitch class', () => {
  const s = new PracticeSession([{ sounding: 60 }], { ignoreOctave: true });
  assert.equal(s.play(72), 'correct');
});

test('skip and back', () => {
  const s = new PracticeSession([{ sounding: 60 }, { sounding: 62 }]);
  s.skip();
  assert.equal(s.index, 1);
  s.back();
  assert.equal(s.index, 0);
  assert.equal(s.results[0].status, 'pending');
});

test('auto octave puts melodies in instrument range', () => {
  const melody = [60, 62, 64, 65, 67]; // C4..G4 concert
  assert.equal(autoOctaveShift(melody, INSTRUMENTS.piano), 0);
  assert.equal(autoOctaveShift(melody, INSTRUMENTS.recorder), 1); // sounds C5.., written C4..
  assert.equal(autoOctaveShift(melody, INSTRUMENTS.trumpet), 0);
});

test('every note in each fingering chart range has a fingering', () => {
  for (const inst of Object.values(INSTRUMENTS)) {
    for (let w = inst.range[0]; w <= inst.range[1]; w++) {
      assert.ok(inst.fingering(w), `${inst.id} ${w}`);
    }
  }
});

test('guitar prefers first-position / open strings', () => {
  assert.deepEqual(guitarPositions(59)[0], { string: 4, fret: 0 }); // B3 = open B
  assert.deepEqual(guitarPositions(60)[0], { string: 4, fret: 1 }); // C4 = B string fret 1
  assert.deepEqual(guitarPositions(40)[0], { string: 0, fret: 0 }); // low E
});

test('clarinet: clarion register is chalumeau a twelfth lower plus register key', () => {
  const { clarinet } = INSTRUMENTS;
  for (let w = 52; w <= 65; w++) {
    const low = clarinet.fingering(w).keys;
    const high = clarinet.fingering(w + 19).keys;
    assert.deepEqual([...high].sort(), [...low, 'R'].sort(), `written ${w}`);
  }
  assert.deepEqual(clarinet.fingering(67).keys, []);       // open G
  assert.deepEqual(clarinet.fingering(70).keys, ['A', 'R']); // throat B-flat
  assert.equal(clarinet.fingering(51), null);
  assert.equal(clarinet.writtenOffset, -2);
});
