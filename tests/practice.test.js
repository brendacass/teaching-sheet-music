import test from 'node:test';
import assert from 'node:assert/strict';
import { renderFingering } from '../site/js/fingering.js';
import { PracticeSession, autoOctaveShift, chordTargets } from '../site/js/practice.js';
import { INSTRUMENTS, guitarPositions, frettedPositions, frettedChord, chordFingering, BANJO_STRINGS, GUITAR_STRINGS } from '../site/js/instruments.js';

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
  assert.deepEqual(guitarPositions(59)[0], { string: 4, fret: 0, open: true }); // B3 = open B
  assert.deepEqual(guitarPositions(60)[0], { string: 4, fret: 1, open: false }); // C4 = B string fret 1
  assert.deepEqual(guitarPositions(40)[0], { string: 0, fret: 0, open: true }); // low E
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

test('banjo: open G tuning and the short 5th string', () => {
  const pos = (m) => frettedPositions(BANJO_STRINGS, m);
  assert.deepEqual(pos(67)[0], { string: 0, fret: 5, open: true });  // g4 = open 5th string
  assert.deepEqual(pos(68)[0], { string: 4, fret: 6, open: false }); // G#4: 1st string fret 6...
  assert.ok(pos(68).some((p) => p.string === 0 && p.fret === 6));    // ...or 5th string fret 6
  assert.ok(!pos(66).some((p) => p.string === 0));                   // 5th string can't go below g4
  assert.deepEqual(pos(62)[0], { string: 4, fret: 0, open: true });  // D4 = open 1st
  assert.deepEqual(pos(55)[0], { string: 2, fret: 0, open: true });  // G3 = open 3rd
  assert.deepEqual(pos(52)[0], { string: 1, fret: 2, open: false }); // E3 = 4th string fret 2
  assert.equal(INSTRUMENTS.banjo.fingering(61), null);               // below open 4th (written)
});

const chordNote = { sounding: 67, pitches: [60, 64, 67] };

test('chord: every pitch is needed, in any order, and only then does it advance', () => {
  const s = new PracticeSession([chordNote, { sounding: 62 }]);
  assert.deepEqual(s.targets, [60, 64, 67]);
  assert.equal(s.play(64), 'partial');
  assert.deepEqual(s.gotPitches, [64]);
  assert.deepEqual(s.remaining, [60, 67]);
  assert.equal(s.index, 0);
  assert.equal(s.play(67), 'partial');
  assert.equal(s.play(60), 'correct');
  assert.equal(s.index, 1);
  assert.deepEqual(s.gotPitches, []);
  assert.equal(s.results[0].status, 'correct'); // no wrong notes on the way
});

test('chord: a wrong note counts as a mistake but keeps what was already played', () => {
  const s = new PracticeSession([chordNote]);
  assert.equal(s.play(60), 'partial');
  assert.equal(s.play(61), 'wrong');
  assert.equal(s.mistakes, 1);
  assert.deepEqual(s.gotPitches, [60]);
  assert.equal(s.play(64), 'partial');
  assert.equal(s.play(67), 'correct');
  assert.equal(s.results[0].status, 'corrected');
  assert.equal(s.play(60), 'done');
});

test('chord: a pitch already played does not count twice', () => {
  const s = new PracticeSession([chordNote]);
  assert.equal(s.play(60), 'partial');
  assert.equal(s.play(60), 'wrong');
  assert.deepEqual(s.remaining, [64, 67]);
});

test('chord: top-only judging (a microphone) asks for the top pitch alone', () => {
  const s = new PracticeSession([chordNote], { topOnly: true });
  assert.deepEqual(s.targets, [67]);
  assert.equal(s.play(67), 'correct');
  assert.deepEqual(chordTargets(chordNote), [60, 64, 67]);
  assert.deepEqual(chordTargets(chordNote, true), [67]);
  assert.deepEqual(chordTargets({ sounding: 62 }), [62]);
});

test('chord: accept-any-octave matches each pitch class; skip and back clear progress', () => {
  const s = new PracticeSession([chordNote, { sounding: 62 }], { ignoreOctave: true });
  assert.equal(s.play(72), 'partial'); // C5 for C4
  assert.deepEqual(s.gotPitches, [60]);
  s.skip();
  assert.deepEqual(s.gotPitches, []);
  s.back();
  assert.deepEqual(s.gotPitches, []);
  assert.equal(s.results[0].status, 'pending');
});

test('fretted chord: one pitch per string, within reach of one hand', () => {
  // Open C major on guitar: C3 E3 G3 C4 E4 (sounding).
  const lists = [48, 52, 55, 60, 64].map(guitarPositions);
  const chosen = frettedChord(lists);
  assert.ok(chosen.every(Boolean));
  assert.equal(new Set(chosen.map((p) => p.string)).size, chosen.length);
  const frets = chosen.filter((p) => !p.open).map((p) => p.fret);
  assert.ok(Math.max(...frets) - Math.min(...frets) <= 3);
  // Two copies of the same pitch cannot both use the only string that reaches it.
  const low = frettedChord([guitarPositions(40), guitarPositions(40)]);
  assert.ok(low.some((p) => p === null));
});

test('chordFingering: piano lights every key; one-note instruments show the top note', () => {
  assert.deepEqual(chordFingering(INSTRUMENTS.piano, [60, 64, 67]).keys, [60, 64, 67]);
  assert.equal(chordFingering(INSTRUMENTS.piano, [60]).key, 60);
  const rec = chordFingering(INSTRUMENTS.recorder, [72, 76]);
  assert.deepEqual(rec, INSTRUMENTS.recorder.fingering(76));
  const banjo = chordFingering(INSTRUMENTS.banjo, [62 + 12, 67 + 12]);
  assert.equal(banjo.kind, 'fretted');
  assert.equal(banjo.chord.length, 2);
  assert.equal(INSTRUMENTS.recorder.polyphonic, undefined);
  assert.equal(INSTRUMENTS.piano.polyphonic, true);
});

test('fretted chord chart names each note and turns played positions green', () => {
  const written = [74, 79]; // banjo: D4 + G4 sounding
  const f = chordFingering(INSTRUMENTS.banjo, written);
  const fresh = renderFingering(f);
  assert.equal((fresh.svg.match(/marker got/g) || []).length, 0);
  assert.match(fresh.caption, /D5: .* · G5: /); // written names, low to high
  const partly = renderFingering(f, [74]);
  assert.equal((partly.svg.match(/marker got/g) || []).length, 1);
  assert.equal((renderFingering(f, written).svg.match(/marker got/g) || []).length, 2);
  // Piano keys already played are marked too.
  assert.match(renderFingering(chordFingering(INSTRUMENTS.piano, [60, 64]), [60]).svg, /key white got/);
});
