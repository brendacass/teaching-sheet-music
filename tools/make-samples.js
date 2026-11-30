// Generates the bundled sample songs in site/songs/ as real MIDI files.
// Run with: npm run samples
import { writeFileSync } from 'node:fs';
import { writeMidi } from '../site/js/midi.js';
import { parseNoteName } from '../site/js/music.js';

const PPQ = 480;

// Each song: notes as "Name:beats" tokens (beats in quarter notes).
const SONGS = [
  {
    file: 'ode-to-joy.mid', title: 'Ode to Joy (Beethoven)', bpm: 100, keySf: 0,
    notes: `E4:1 E4:1 F4:1 G4:1  G4:1 F4:1 E4:1 D4:1  C4:1 C4:1 D4:1 E4:1  E4:1.5 D4:0.5 D4:2
            E4:1 E4:1 F4:1 G4:1  G4:1 F4:1 E4:1 D4:1  C4:1 C4:1 D4:1 E4:1  D4:1.5 C4:0.5 C4:2`,
  },
  {
    file: 'twinkle.mid', title: 'Twinkle, Twinkle, Little Star', bpm: 100, keySf: 0,
    notes: `C4:1 C4:1 G4:1 G4:1  A4:1 A4:1 G4:2  F4:1 F4:1 E4:1 E4:1  D4:1 D4:1 C4:2
            G4:1 G4:1 F4:1 F4:1  E4:1 E4:1 D4:2  G4:1 G4:1 F4:1 F4:1  E4:1 E4:1 D4:2
            C4:1 C4:1 G4:1 G4:1  A4:1 A4:1 G4:2  F4:1 F4:1 E4:1 E4:1  D4:1 D4:1 C4:2`,
  },
  {
    file: 'mary.mid', title: 'Mary Had a Little Lamb', bpm: 110, keySf: 0,
    notes: `E4:1 D4:1 C4:1 D4:1  E4:1 E4:1 E4:2  D4:1 D4:1 D4:2  E4:1 G4:1 G4:2
            E4:1 D4:1 C4:1 D4:1  E4:1 E4:1 E4:1 E4:1  D4:1 D4:1 E4:1 D4:1  C4:4`,
  },
  {
    file: 'hot-cross-buns.mid', title: 'Hot Cross Buns', bpm: 100, keySf: 1,
    notes: `B4:1 A4:1 G4:2  B4:1 A4:1 G4:2
            G4:0.5 G4:0.5 G4:0.5 G4:0.5 A4:0.5 A4:0.5 A4:0.5 A4:0.5  B4:1 A4:1 G4:2`,
  },
  {
    file: 'minuet-in-g.mid', title: 'Minuet in G (Petzold), opening', bpm: 96, keySf: 1,
    timeSig: { num: 3, den: 4 },
    notes: `D5:1 G4:0.5 A4:0.5 B4:0.5 C5:0.5  D5:1 G4:1 G4:1
            E5:1 C5:0.5 D5:0.5 E5:0.5 F#5:0.5  G5:1 G4:1 G4:1
            C5:1 D5:0.5 C5:0.5 B4:0.5 A4:0.5  B4:1 C5:0.5 B4:0.5 A4:0.5 G4:0.5
            F#4:1 G4:0.5 A4:0.5 B4:0.5 G4:0.5  A4:3`,
  },
  {
    file: 'c-major-scale.mid', title: 'C major scale', bpm: 90, keySf: 0,
    notes: 'C4:1 D4:1 E4:1 F4:1 G4:1 A4:1 B4:1 C5:1 B4:1 A4:1 G4:1 F4:1 E4:1 D4:1 C4:2',
  },
  {
    file: 'f-major-scale.mid', title: 'F major scale', bpm: 90, keySf: -1,
    notes: 'F4:1 G4:1 A4:1 Bb4:1 C5:1 D5:1 E5:1 F5:1 E5:1 D5:1 C5:1 Bb4:1 A4:1 G4:1 F4:2',
  },
  {
    file: 'chromatic.mid', title: 'Chromatic warm-up (accidentals)', bpm: 80, keySf: 0,
    notes: 'C4:1 C#4:1 D4:1 D#4:1 E4:1 F4:1 F#4:1 G4:1 G#4:1 A4:1 A#4:1 B4:1 C5:4',
  },
];

const index = [];
for (const song of SONGS) {
  let tick = 0;
  const notes = song.notes.trim().split(/\s+/).map((tok) => {
    const [name, beats] = tok.split(':');
    const durTicks = Math.round(parseFloat(beats) * PPQ);
    const n = { pitch: parseNoteName(name), startTick: tick, durTicks: Math.round(durTicks * 0.95) };
    tick += durTicks;
    return n;
  });
  const bytes = writeMidi({ ppq: PPQ, bpm: song.bpm, keySf: song.keySf, timeSig: song.timeSig, name: song.title, notes });
  writeFileSync(new URL(`../site/songs/${song.file}`, import.meta.url), bytes);
  index.push({ file: song.file, title: song.title });
}
writeFileSync(new URL('../site/songs/index.json', import.meta.url), JSON.stringify(index, null, 2) + '\n');
console.log(`Wrote ${index.length} songs.`);
