import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseMidi, writeMidi, extractMelody, extractChords, defaultPart, getPart, listParts, skyline, songMeta } from '../site/js/midi.js';

const toBuffer = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);

test('write then parse round-trips notes and metadata', () => {
  const notes = [
    { pitch: 60, startTick: 0, durTicks: 480 },
    { pitch: 62, startTick: 480, durTicks: 240 },
    { pitch: 64, startTick: 720, durTicks: 960 },
  ];
  const bytes = writeMidi({ ppq: 480, bpm: 120, keySf: -2, timeSig: { num: 3, den: 4 }, name: 'Test', notes });
  const midi = parseMidi(toBuffer(bytes));
  assert.equal(midi.ppq, 480);
  assert.deepEqual(songMeta(midi), { timeSig: { num: 3, den: 4 }, keySf: -2, bpm: 120 });
  const id = defaultPart(midi);
  assert.equal(getPart(midi, id).name, 'Test');
  assert.deepEqual(extractMelody(midi, id), notes);
});

test('handles running status and note-on velocity 0 as note-off', () => {
  // Hand-built single-track format 0 file.
  const track = [
    0x00, 0x90, 60, 100, // note on C4
    0x60, 62, 100,       // running status: note on D4 after 96 ticks
    0x60, 60, 0,         // running status: C4 off (vel 0)
    0x00, 62, 0,         // D4 off
    0x00, 0xff, 0x2f, 0x00,
  ];
  const bytes = new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track,
  ]);
  const midi = parseMidi(toBuffer(bytes));
  const ns = midi.tracks[0].notes;
  assert.equal(ns.length, 2);
  assert.deepEqual(ns.map((n) => [n.pitch, n.startTick, n.durTicks]), [[60, 0, 192], [62, 96, 96]]);
});

test('melody extraction keeps the top note of chords and trims overlaps', () => {
  const notes = [
    { pitch: 48, startTick: 0, durTicks: 960 },
    { pitch: 64, startTick: 0, durTicks: 960 },
    { pitch: 67, startTick: 480, durTicks: 480 },
  ];
  const midi = parseMidi(toBuffer(writeMidi({ notes })));
  assert.deepEqual(extractMelody(midi, defaultPart(midi)), [
    { pitch: 64, startTick: 0, durTicks: 480 },
    { pitch: 67, startTick: 480, durTicks: 480 },
  ]);
});

test('rejects non-MIDI data', () => {
  assert.throws(() => parseMidi(new TextEncoder().encode('hello world!!').buffer), /Not a MIDI file/);
});

test('bundled sample songs all parse', () => {
  const dir = new URL('../site/songs/', import.meta.url);
  const index = JSON.parse(readFileSync(new URL('index.json', dir)));
  const files = readdirSync(dir).filter((f) => f.endsWith('.mid'));
  assert.equal(index.length, files.length);
  for (const { file } of index) {
    const midi = parseMidi(toBuffer(readFileSync(new URL(file, dir))));
    assert.ok(listParts(midi).length === 1, file);
    assert.ok(extractMelody(midi, defaultPart(midi)).length > 5, file);
  }
});

// --- Multi-instrument files ------------------------------------------------

const q = 480; // one quarter note
const line = (pitches, dur = q, start = 0) => pitches.map((pitch, i) => ({ pitch, startTick: start + i * dur, durTicks: dur }));

test('picks the melodic part over a chordal piano with a walking bass', () => {
  // Modelled on a clarinet + piano arrangement: the piano plays a triad on every
  // beat plus a bass note that starts halfway through each beat.
  const tune = [67, 67, 65, 67, 63, 62, 60, 67, 67, 65, 67, 63];
  const chords = tune.flatMap((_, i) => [60, 63, 67].map((pitch) => ({ pitch, startTick: i * q, durTicks: q })));
  const bass = tune.map((_, i) => ({ pitch: 48 - (i % 5), startTick: i * q + q / 2, durTicks: q / 2 }));
  const midi = parseMidi(toBuffer(writeMidi({
    parts: [
      { name: 'Piano', channel: 1, notes: [...chords, ...bass] },
      { name: 'Clarinet in Bb', channel: 3, notes: line(tune) },
    ],
  })));

  const parts = listParts(midi);
  assert.deepEqual(parts.map((p) => p.name), ['Piano', 'Clarinet in Bb']);
  assert.equal(defaultPart(midi), parts[1].id, 'the single-line part wins even though the piano has more notes');
  assert.ok(parts[0].noteCount > parts[1].noteCount);

  // Even when the piano is chosen, bass notes starting under a sounding chord are
  // not melody: its skyline is just the top of each triad, one note per beat.
  const piano = extractMelody(midi, parts[0].id);
  assert.deepEqual(piano.map((n) => n.pitch), tune.map(() => 67));
  assert.ok(piano.every((n) => n.durTicks === q));
});

test('splits a format 0 file into one part per channel and labels them by GM instrument', () => {
  const melody = line([72, 74, 76, 77, 79, 77, 76, 74]);
  const chords = [0, 4].flatMap((b) => [60, 64, 67].map((pitch) => ({ pitch, startTick: b * q, durTicks: 4 * q })));
  const bassLine = line([36, 43, 36, 43, 36, 43, 36, 43], q);
  const midi = parseMidi(toBuffer(writeMidi({
    format: 0,
    parts: [
      { name: 'My Song', channel: 0, program: 73, notes: melody },
      { channel: 1, program: 0, notes: chords },
      { channel: 2, program: 32, notes: bassLine },
      { channel: 9, notes: line([36, 38, 36, 38], q) }, // drums are never offered
    ],
  })));

  assert.equal(midi.format, 0);
  assert.equal(midi.tracks.length, 1);
  const parts = listParts(midi);
  assert.deepEqual(parts.map((p) => p.name), ['My Song – Flute', 'My Song – Acoustic Grand Piano', 'My Song – Acoustic Bass']);
  assert.equal(defaultPart(midi), parts[0].id);
  assert.deepEqual(extractMelody(midi, parts[0].id).map((n) => n.pitch), [72, 74, 76, 77, 79, 77, 76, 74]);
  assert.deepEqual(extractMelody(midi, parts[2].id).map((n) => n.pitch), [36, 43, 36, 43, 36, 43, 36, 43]);
});

test('parts without a name or program fall back to track and channel numbers', () => {
  const midi = parseMidi(toBuffer(writeMidi({
    format: 0,
    parts: [{ channel: 0, notes: line([60, 62, 64]) }, { channel: 4, notes: line([48, 50, 52]) }],
  })));
  assert.deepEqual(listParts(midi).map((p) => p.name), ['Track 1 – channel 1', 'Track 1 – channel 5']);
});

test('parts with the same label are told apart by channel', () => {
  const midi = parseMidi(toBuffer(writeMidi({
    format: 0,
    parts: [{ channel: 0, program: 0, notes: line([60, 62, 64]) }, { channel: 1, program: 0, notes: line([48, 50, 52]) }],
  })));
  assert.deepEqual(listParts(midi).map((p) => p.name), [
    'Acoustic Grand Piano (channel 1)', 'Acoustic Grand Piano (channel 2)',
  ]);
});

test('skyline ignores keyswitch blips and treats tiny overlaps as legato', () => {
  const notes = [
    { pitch: 24, startTick: 0, durTicks: 10 },   // sample-library keyswitch: shorter than a 128th
    { pitch: 67, startTick: 480, durTicks: 500 }, // overlaps the next note by 20 ticks: legato
    { pitch: 65, startTick: 960, durTicks: 480 },
  ];
  assert.deepEqual(skyline(notes, 480), [
    { pitch: 67, startTick: 480, durTicks: 480 },
    { pitch: 65, startTick: 960, durTicks: 480 },
  ]);
});

test('skyline ignores lower notes that start under a held melody note but follows a higher one', () => {
  const notes = [
    { pitch: 67, startTick: 0, durTicks: 960 },
    { pitch: 55, startTick: 480, durTicks: 480 }, // under the held 67: bass, not melody
    { pitch: 72, startTick: 720, durTicks: 240 }, // above it: takes over the melody
  ];
  assert.deepEqual(skyline(notes, 480), [
    { pitch: 67, startTick: 0, durTicks: 720 },
    { pitch: 72, startTick: 720, durTicks: 240 },
  ]);
});

test('tolerates a text meta event whose length is shorter than its text', () => {
  const name = [...'Banjo gDGBD'].map((c) => c.charCodeAt(0));
  const track = [
    0x00, 0xff, 0x03, name.length - 1, ...name, // declared length is one byte short
    0x00, 0xc0, 105,
    0x00, 0x90, 60, 100,
    0x60, 0x80, 60, 0,
    0x00, 0xff, 0x2f, 0x00,
  ];
  const bytes = new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track,
  ]);
  const midi = parseMidi(toBuffer(bytes));
  assert.equal(midi.tracks[0].name, 'Banjo gDGBD');
  assert.deepEqual(midi.tracks[0].notes.map((n) => [n.pitch, n.startTick, n.durTicks]), [[60, 0, 96]]);
});

test('leaves a correct text meta length alone', () => {
  const name = [...'Piano'].map((c) => c.charCodeAt(0));
  const track = [0x00, 0xff, 0x03, name.length, ...name, 0x00, 0x90, 60, 100, 0x10, 0x80, 60, 0, 0x00, 0xff, 0x2f, 0x00];
  const bytes = new Uint8Array([
    0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, track.length, ...track,
  ]);
  const midi = parseMidi(toBuffer(bytes));
  assert.equal(midi.tracks[0].name, 'Piano');
  assert.equal(midi.tracks[0].notes.length, 1);
});

test('skyline keeps only the top note unless asked for chords', () => {
  const notes = [60, 64, 67].map((pitch) => ({ pitch, startTick: 0, durTicks: 480 }));
  assert.deepEqual(skyline(notes, 480), [{ pitch: 67, startTick: 0, durTicks: 480 }]);
  assert.deepEqual(skyline(notes, 480, { chords: true }), [{ pitch: 67, startTick: 0, durTicks: 480, pitches: [60, 64, 67] }]);
});

test('chords: a slightly rolled chord is one chord, a later note is not', () => {
  const q = 480;
  const notes = [
    { pitch: 60, startTick: 0, durTicks: q },
    { pitch: 64, startTick: 6, durTicks: q },   // 6 ticks late: same chord
    { pitch: 67, startTick: 12, durTicks: q },
    { pitch: 62, startTick: q, durTicks: q },   // next beat: its own note
    { pitch: 62, startTick: q, durTicks: q },   // doubled: counted once
  ];
  const line = skyline(notes, q, { chords: true });
  assert.deepEqual(line.map((n) => n.pitches), [[60, 64, 67], [62]]);
  assert.deepEqual(line.map((n) => n.pitch), [67, 62]);
  // Without chords the staggered onsets stay separate notes, as before.
  assert.deepEqual(skyline(notes, q).map((n) => n.startTick), [0, 6, 12, q]);
});

test('chords: notes starting under a held melody note are still left out', () => {
  const q = 480;
  const notes = [
    { pitch: 72, startTick: 0, durTicks: 4 * q },
    { pitch: 48, startTick: q, durTicks: q },
    { pitch: 52, startTick: q, durTicks: q },
  ];
  assert.deepEqual(skyline(notes, q, { chords: true }).map((n) => n.pitches), [[72]]);
});

test('extractChords reads a part as chords and leaves extractMelody alone', () => {
  const q = 480;
  const chords = [0, 1].flatMap((i) => [60, 64, 67].map((pitch) => ({ pitch, startTick: i * q, durTicks: q })));
  const bytes = writeMidi({ ppq: q, bpm: 120, keySf: 0, timeSig: { num: 4, den: 4 }, name: 'Chords', notes: chords });
  const midi = parseMidi(toBuffer(bytes));
  const id = defaultPart(midi);
  assert.deepEqual(extractChords(midi, id).map((n) => n.pitches), [[60, 64, 67], [60, 64, 67]]);
  assert.deepEqual(extractMelody(midi, id).map((n) => n.pitch), [67, 67]);
  assert.ok(extractMelody(midi, id).every((n) => !('pitches' in n)));
  assert.deepEqual(extractChords(midi, 'nope'), []);
});
