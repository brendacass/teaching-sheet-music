import test from 'node:test';
import assert from 'node:assert/strict';
import {
  spell, noteName, parseNoteName, staffPosition, keyAlterations, transposeKey,
  quantizeDuration, buildNotation, chooseClef, freqToMidi, midiToFreq,
} from '../site/js/music.js';

test('note names and parsing round-trip', () => {
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(61), 'C♯4');
  assert.equal(noteName(70, true), 'B♭4');
  for (const n of ['C4', 'F#5', 'Bb3', 'A0', 'C8']) {
    assert.equal(noteName(parseNoteName(n), n.includes('b')), n.replace('#', '♯').replace('b', '♭'));
  }
});

test('frequency conversion', () => {
  assert.equal(midiToFreq(69), 440);
  assert.ok(Math.abs(freqToMidi(261.6256) - 60) < 0.001);
});

test('staff positions', () => {
  assert.equal(staffPosition(spell(64), 'treble'), 0); // E4 bottom line
  assert.equal(staffPosition(spell(77), 'treble'), 8); // F5 top line
  assert.equal(staffPosition(spell(60), 'treble'), -2); // middle C, ledger line
  assert.equal(staffPosition(spell(43), 'bass'), 0); // G2
  assert.equal(staffPosition(spell(57), 'bass'), 8); // A3
});

test('key signatures', () => {
  assert.deepEqual(keyAlterations(2), { C: 1, D: 0, E: 0, F: 1, G: 0, A: 0, B: 0 });
  assert.equal(keyAlterations(-1).B, -1);
  assert.equal(transposeKey(0, 2), 2);   // C concert -> D for B-flat trumpet
  assert.equal(transposeKey(-1, 2), 1);  // F -> G
  assert.equal(transposeKey(5, 2), -5);  // B -> C# (7#) shown as Db (5b)
  assert.equal(transposeKey(1, 12), 1);
});

test('duration quantization', () => {
  assert.deepEqual(quantizeDuration(1), { beats: 1, type: 'quarter', dots: 0 });
  assert.deepEqual(quantizeDuration(0.95 * 1.5), { beats: 1.5, type: 'quarter', dots: 1 });
  assert.equal(quantizeDuration(0.5).type, 'eighth');
  assert.equal(quantizeDuration(3.8).type, 'whole');
});

test('accidentals follow bar rules', () => {
  // C C# C | C  in 4/4 at 480 ppq
  const melody = [60, 61, 60, 60].map((pitch, i) => ({ pitch, startTick: i * (i < 3 ? 480 : 640), durTicks: 480 }));
  melody[3].startTick = 1920; // next bar
  const { notes } = buildNotation(melody, { ppq: 480, timeSig: { num: 4, den: 4 }, keySf: 0 });
  assert.deepEqual(notes.map((n) => n.accidental), [null, '♯', '♮', null]);
});

test('key signature suppresses in-key accidentals; transposition shifts key', () => {
  const melody = [{ pitch: 66, startTick: 0, durTicks: 480 }]; // F#4 in G major
  const g = buildNotation(melody, { ppq: 480, timeSig: { num: 3, den: 4 }, keySf: 1 });
  assert.equal(g.notes[0].accidental, null);
  // B-flat trumpet: concert F#4 is written G#4, key G -> A (3 sharps)
  const t = buildNotation(melody, { ppq: 480, timeSig: { num: 3, den: 4 }, keySf: 1, writtenOffset: -2 });
  assert.equal(t.keySf, 3);
  assert.equal(t.notes[0].written, 68);
  assert.equal(t.notes[0].accidental, null);
});

test('clef choice', () => {
  assert.equal(chooseClef([40, 45, 50]), 'bass');
  assert.equal(chooseClef([60, 64, 67]), 'treble');
  assert.equal(chooseClef([40, 45], ['treble']), 'treble');
});

test('a chord becomes one notation note listing every pitch, low to high', () => {
  const melody = [{ pitch: 67, pitches: [60, 64, 67], startTick: 0, durTicks: 480 }];
  const { notes } = buildNotation(melody, { ppq: 480, timeSig: { num: 4, den: 4 }, keySf: 0 });
  const n = notes[0];
  assert.deepEqual(n.pitches, [60, 64, 67]);
  assert.deepEqual(n.chord.map((c) => c.name), ['C4', 'E4', 'G4']);
  assert.equal(n.name, 'C4 + E4 + G4');
  assert.equal(n.sounding, 67);   // the top pitch still stands for the note
  assert.equal(n.written, 67);
});

test('a plain note is a chord of one, so nothing downstream needs a special case', () => {
  const { notes } = buildNotation([{ pitch: 61, startTick: 0, durTicks: 480 }], { ppq: 480, timeSig: { num: 4, den: 4 }, keySf: 0 });
  assert.equal(notes[0].chord.length, 1);
  assert.deepEqual(notes[0].pitches, [61]);
  assert.equal(notes[0].name, 'C♯4');
  assert.equal(notes[0].accidental, '♯');
});

test('chords transpose and apply bar-scoped accidentals per pitch', () => {
  const q = 480;
  const melody = [
    { pitch: 66, pitches: [62, 66], startTick: 0, durTicks: q },        // D4 + F#4
    { pitch: 66, pitches: [62, 66], startTick: q, durTicks: q },        // same bar: no repeat of the #
    { pitch: 66, pitches: [62, 66], startTick: 4 * q, durTicks: q },    // next bar: the # returns
  ];
  const { notes } = buildNotation(melody, { ppq: q, timeSig: { num: 4, den: 4 }, keySf: 0 });
  assert.deepEqual(notes.map((n) => n.chord.map((c) => c.accidental)), [[null, '♯'], [null, null], [null, '♯']]);
  // B-flat trumpet reads a major second higher; octave shift moves every pitch.
  const t = buildNotation(melody.slice(0, 1), { ppq: q, timeSig: { num: 4, den: 4 }, keySf: 0, writtenOffset: -2, octaveShift: 1 });
  assert.deepEqual(t.notes[0].chord.map((c) => c.sounding), [74, 78]);
  assert.deepEqual(t.notes[0].chord.map((c) => c.written), [76, 80]);
});
