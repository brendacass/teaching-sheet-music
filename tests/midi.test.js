import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { parseMidi, writeMidi, extractMelody, defaultTrack, songMeta, playableTracks } from '../site/js/midi.js';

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
  const t = defaultTrack(midi);
  assert.equal(midi.tracks[t].name, 'Test');
  assert.deepEqual(extractMelody(midi, t), notes);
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
  assert.deepEqual(extractMelody(midi, defaultTrack(midi)), [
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
    assert.ok(playableTracks(midi).length === 1, file);
    assert.ok(extractMelody(midi, defaultTrack(midi)).length > 5, file);
  }
});
