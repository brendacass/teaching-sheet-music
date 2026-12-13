# teaching-sheet-music
A web app that loads sheet music defined in Midi, listens for your playing, showing what note you actually played beside the note in the sheet. If you got it right it advances to the next note. Also shows fingering for the instrument to play that note.

## Features

- **MIDI in, notation out.** Load a bundled song or open any `.mid` file. The app splits the file into parts (one per instrument/channel, so single-track files with several instruments work too), picks the part that looks most like a melody (you can choose another from the Part menu), reduces it to a single line (or, on piano, guitar and banjo, a line of chords), and draws it on a staff with clef, key signature, time signature, bar lines, and accidentals that follow bar rules.
- **Play along with the band.** Press **▶ Play along** and the song runs at tempo after a one-bar count-in: the other parts of the MIDI file play as backing (each with a synth voice matched to its General MIDI instrument), the staff follows along, and every note is judged on pitch *and* timing (on time, early or late). Choose a slower speed (50–100%) to practise, and optionally turn on a click or a melody guide that plays your own part. With a microphone, **use headphones** so it doesn't hear the backing.
- **Rests.** Silences in the melody line are drawn as rests (whole-bar, whole, half, quarter, eighth, sixteenth, dotted where they fit exactly), split at bar lines and placed on the beat, so three beats of rest starting on beat 2 read as quarter + half. A note that fills at least 70% of the time to the next one is treated as legato and written at the full length with no rest; a shorter one, such as a staccato note, keeps its own length and gets a rest for the remainder. Rests are drawn only; they are not scored in practice or play-along.
- **Chords.** On piano, guitar and banjo the *Chords* box (on by default) keeps every note that starts together with a melody note, so a chord is drawn as stacked noteheads on one stem, with seconds placed either side of the stem and accidentals in columns. A chord is right once all its notes have been played, in any order, and the notes you have played turn green while you finish it. In a play-along all of a chord's notes must land inside its timing window. The fingering panel lights every piano key of the chord, and for guitar and banjo it picks one string per note within a hand's reach. A microphone hears one note at a time, so with only a microphone a chord is judged on its top note (the staff still shows the whole chord); use a MIDI keyboard or the on-screen keys to be judged on all of it. Recorder, trumpet and clarinet play one note at a time, so they get the melody only.
- **Listens to you play.** It detects pitch from the microphone with the YIN algorithm, or reads note-ons from a Web MIDI keyboard. When Piano is selected you can also click the on-screen keys.
- **Shows what you played next to what was written.** The note you played appears as a red ghost note beside the highlighted note, with a "too high", "too low" or "wrong octave" hint and a cents tuner. A correct note turns green and the app moves to the next one.
- **Fingering charts** for piano (key highlight), soprano recorder (baroque fingering), B♭ trumpet (valves), B♭ clarinet (Boehm/French system, E3–C6 written), guitar, and 5-string banjo in open G (gDGBD). For guitar and banjo it shows string and fret, preferring open strings and low frets.
- **Transposing instruments are handled.** MIDI is treated as concert pitch. The staff shows the instrument's *written* pitch, e.g. a major 2nd up for trumpet with the key signature transposed, an octave down for recorder, and an octave up for guitar. An auto-octave shift fits the melody to the instrument's range, and you can adjust it with the Octave − / + buttons.
- Everything runs client-side, so no audio leaves the browser.

## Running locally

No build step. Serve the `site/` folder over HTTP (ES modules don't load from `file://`):

```sh
npm run serve        # python3 -m http.server 8000 --directory site
# open http://localhost:8000
```

Browsers only allow microphone access on `localhost` or HTTPS, and GitHub Pages is HTTPS.

## Tests

```sh
npm test             # node --test, no dependencies
```

The tests cover MIDI parsing (running status, velocity-0 note-offs, chords, bad text-event lengths), part splitting and melody extraction for multi-instrument files, tempo maps and play-along timing judgement, notation (staff positions, key signatures, transposition, bar-scoped accidentals, chords and rests and their staff layout), pitch detection on synthetic tones, the onset tracker, practice-session logic (including chords), and fingering-chart coverage.

## Deploying to GitHub Pages

`.github/workflows/pages.yml` runs the tests and publishes `site/` on every push to `main`. One-time setup: **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Sample songs

`site/songs/*.mid` are generated by `npm run samples` from `tools/make-samples.js`. To add a song, add an entry there, or drop a `.mid` file into `site/songs/` and list it in `site/songs/index.json`.

## Layout

| Path | Purpose |
| --- | --- |
| `site/js/midi.js` | SMF parser/writer, part splitting, melody scoring and extraction |
| `site/js/gm.js` | General MIDI instrument names |
| `site/js/music.js` | Spelling, staff positions, key signatures, durations, notation model |
| `site/js/pitch.js` | YIN pitch detection and onset tracking |
| `site/js/practice.js` | Step-by-step practice session and auto octave |
| `site/js/playalong.js` | Timed play-along session: judges pitch and timing against a clock |
| `site/js/timing.js` | Tempo map (ticks to seconds, with tempo changes) and beat grid |
| `site/js/backing.js` | Web Audio synth and look-ahead scheduler for backing parts and click |
| `site/js/instruments.js` | Instrument ranges, transpositions and fingering tables |
| `site/js/staff.js`, `fingering.js` | SVG rendering |
| `site/js/audio.js` | Microphone, Web MIDI and reference-tone playback |
| `site/js/app.js` | UI wiring |

## Known limitations (first pass)

- One line of notes or chords only: the melody, plus whatever starts together with it. Other voices that move under a held melody note are left out, and a chord's notes all take the melody note's length. Eighth notes use flags rather than beams, there is no grand staff for piano (one clef is chosen for the whole part, so wide chords use many ledger lines), and the first time and key signature apply to the whole song.
- Rests come from gaps in the extracted line, so on a part with sustained accompaniment under the melody they show where the *melody* is silent, not the whole part. There are no multi-bar rest signs, no ties (a note held longer than a bar is shown as a whole note), and no rests after the last note.
- Chords are grouped from notes that start within a 32nd note of each other; a slower roll or arpeggio shows as separate notes. In a play-along a chord with a note missing when its window closes counts as wrong.
- Guitar and banjo chords are fitted to one string per note, with no barre or open-string-ringing logic; if a chord can't be fitted, the caption names the notes left out.
- Play-along timing on a microphone depends on the device: the app can't know how long the signal takes to reach it, so it assumes 100 ms, adjustable under *Microphone check → Mic timing delay*. If notes are marked early, raise it; if late, lower it. A MIDI keyboard needs no adjustment. Bluetooth headphones add delay the app can only partly detect.
- Backing is a simple built-in synth, and drum parts (channel 10) are not played. A tempo map is honoured, but only the first time signature is used for the count-in and click.
- Pitch detection is monophonic. Repeated notes on the mic need a clear re-articulation (a gap or a tongued restart).
- Get a teacher to check the recorder chart (baroque fingering), especially the cross-fingered chromatic notes in the upper register.
- The clarinet chart shows one standard fingering per note, through C6 (no altissimo). Where alternatives exist, such as left or right pinky keys, the fork B3/F♯5, or E♭4/B♭5 with the side key, it picks one. Have a clarinet teacher confirm those choices.
- Banjo assumes open G tuning and shows a single note per position, not chord shapes or rolls. It picks the lowest fret, so the open 5th string is used for G4.
