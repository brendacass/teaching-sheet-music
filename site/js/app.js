import { parseMidi, listParts, getPart, extractMelody, extractChords, defaultPart, songMeta } from './midi.js';
import { tempoMap, beatTicks } from './timing.js';
import { TimedSession } from './playalong.js';
import { Backing, timbreFor } from './backing.js';
import { buildNotation, chooseClef, freqToMidi, noteName } from './music.js';
import { renderStaff } from './staff.js';
import { renderFingering } from './fingering.js';
import { INSTRUMENTS, chordFingering } from './instruments.js';
import { PracticeSession, autoOctaveShift, chordTargets } from './practice.js';
import { MicListener, MidiInput, playTone, getAudioContext, unlockAudio, installAudioUnlock, audioState } from './audio.js';

const $ = (id) => document.getElementById(id);

const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};

// iPad/iPhone Safari delivers a much quieter raw mic signal when voice processing
// is off, and iPadOS has no input-gain setting, so start those devices boosted.
const isAppleMobile = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const DEFAULT_BOOST_DB = isAppleMobile ? 18 : 0;

function boostDb() {
  const v = Number(store.get('micBoostDb', DEFAULT_BOOST_DB));
  return Number.isFinite(v) ? v : DEFAULT_BOOST_DB;
}

function showBoost(db) {
  $('diag-boost').value = db;
  $('diag-boost-val').textContent = `+${db} dB`;
}

const state = {
  midi: null,
  title: '',
  partId: null,
  melody: [],
  meta: null,
  instrument: INSTRUMENTS[store.get('instrument', 'piano')] || INSTRUMENTS.piano,
  octaveShift: 0,
  notation: null,
  clef: 'treble',
  session: null,
  played: null, // { written, correct }
  mic: null,
  midiIn: null,
  play: null, // { session, backing, t0, end, ... } while a play-along is running
};

// Chords are shown (and asked for) only on instruments that can sound several notes at once.
const chordsWanted = () => $('chords-on').checked && !!state.instrument.polyphonic;

/** Every pitch in the melody line, chords included. */
const allPitches = () => state.melody.flatMap((n) => n.pitches ?? [n.pitch]);

/** A microphone hears one note at a time, so with only a mic a chord is judged on its top note. */
const topOnly = () => !!state.mic && !state.midiIn;

// ---------- Setup ----------

/** Chords need an instrument that can play them; say so rather than silently ignoring the box. */
function updateChordsControl() {
  const ok = !!state.instrument.polyphonic;
  $('chords-on').disabled = !ok;
  $('chords-label').title = ok ? 'Show every note that sounds together, and ask for all of them'
    : `${state.instrument.name} plays one note at a time, so only the melody (the top note of each chord) is used`;
}

function initInstrumentSelect() {
  const sel = $('instrument-select');
  for (const inst of Object.values(INSTRUMENTS)) {
    sel.add(new Option(inst.name, inst.id, false, inst.id === state.instrument.id));
  }
  sel.addEventListener('change', () => {
    state.instrument = INSTRUMENTS[sel.value];
    store.set('instrument', sel.value);
    updateChordsControl();
    if (state.partId) { selectPart(state.partId); return; } // the line may gain or lose its chords
    rebuild();
  });
}

async function initSongs() {
  const sel = $('song-select');
  let songs = [];
  try {
    songs = await (await fetch('songs/index.json')).json();
  } catch (e) {
    console.error(e);
  }
  for (const s of songs) sel.add(new Option(s.title, s.file));
  sel.addEventListener('change', () => loadSongFromUrl(sel.value, sel.selectedOptions[0].text));
  if (songs.length) {
    const saved = store.get('song', songs[0].file);
    const pick = songs.find((s) => s.file === saved) || songs[0];
    sel.value = pick.file;
    await loadSongFromUrl(pick.file, pick.title);
  }
}

async function loadSongFromUrl(file, title) {
  try {
    const buf = await (await fetch(`songs/${file}`)).arrayBuffer();
    store.set('song', file);
    loadMidi(buf, title);
  } catch (e) {
    showError(`Could not load ${title}: ${e.message}`);
  }
}

function loadMidi(buffer, title) {
  let midi;
  try {
    midi = parseMidi(buffer);
  } catch (e) {
    showError(`That file could not be read as MIDI: ${e.message}`);
    return;
  }
  const parts = listParts(midi);
  if (!parts.length) {
    showError('That MIDI file has no pitched notes.');
    return;
  }
  state.midi = midi;
  state.title = title;
  state.meta = songMeta(midi);
  const tsel = $('track-select');
  tsel.innerHTML = '';
  const best = defaultPart(midi);
  for (const p of parts) {
    const star = parts.length > 1 && p.id === best ? ' ★ suggested' : '';
    tsel.add(new Option(`${p.name} (${p.melody.length} notes)${star}`, p.id));
  }
  tsel.disabled = parts.length < 2;
  selectPart(best);
}

function selectPart(id) {
  state.partId = id;
  $('track-select').value = id;
  state.melody = chordsWanted() ? extractChords(state.midi, id) : extractMelody(state.midi, id);
  state.octaveShift = autoOctaveShift(allPitches(), state.instrument);
  rebuild();
}

function rebuild() {
  if (!state.midi) return;
  stopPlay();
  const inst = state.instrument;
  state.notation = buildNotation(state.melody, {
    ppq: state.midi.ppq,
    timeSig: state.meta.timeSig,
    keySf: state.meta.keySf,
    writtenOffset: inst.writtenOffset,
    octaveShift: state.octaveShift,
  });
  state.clef = chooseClef(state.notation.notes.flatMap((n) => n.chord.map((c) => c.written)), inst.clefs);
  state.session = new PracticeSession(state.notation.notes, { ignoreOctave: $('ignore-octave').checked, topOnly: topOnly() });
  state.played = null;
  $('played-name').textContent = '—';
  $('played-name').className = 'readout-note';
  $('played-sub').textContent = '';
  $('oct-value').value = state.octaveShift > 0 ? `+${state.octaveShift}` : String(state.octaveShift);
  $('song-title').textContent = state.title;
  const outOfRange = state.notation.notes.filter((n) => n.chord.some((c) => c.written < inst.range[0] || c.written > inst.range[1])).length;
  const chordCount = state.notation.notes.filter((n) => n.chord.length > 1).length;
  $('song-info').textContent = [
    `${state.notation.notes.length} notes`,
    chordCount ? `${chordCount} chord${chordCount > 1 ? 's' : ''}` : '',
    `${state.meta.timeSig.num}/${state.meta.timeSig.den}`,
    `♩ = ${state.meta.bpm}`,
    outOfRange ? `⚠ ${outOfRange} note${outOfRange > 1 ? 's' : ''} outside ${inst.name} range` : '',
  ].filter(Boolean).join(' · ');
  setFeedback('');
  render();
}

// ---------- Rendering ----------

function render() {
  const { session, notation } = state;
  if (!session) return;
  const { svg, currentX } = renderStaff(notation, {
    clef: state.clef,
    current: session.index,
    results: session.results,
    played: state.played,
    got: session.gotPitches,
  });
  const scroller = $('staff-scroll');
  scroller.innerHTML = svg;
  scroller.scrollLeft = Math.max(0, currentX - scroller.clientWidth / 3);

  const total = notation.notes.length;
  $('progress').textContent = session.done
    ? `Finished · ${total} / ${total}`
    : `Note ${session.index + 1} / ${total} · ${session.mistakes} wrong note${session.mistakes === 1 ? '' : 's'}`;

  const exp = session.expected;
  const inst = state.instrument;
  $('expected-name').textContent = exp ? exp.name : '✓';
  const partial = !!exp && exp.pitches.length > 1 && session.topOnly;
  $('expected-sub').textContent = [
    exp && inst.writtenOffset !== 0 ? `sounds as ${exp.soundingName}` : '',
    partial ? `chord: the microphone hears one note, so play the top one (${exp.chord[exp.chord.length - 1].name})` : '',
  ].filter(Boolean).join(' · ');
  $('fingering-title').textContent = inst.name;

  if (exp) {
    // Show the whole chord, or just its top note when only that is being judged.
    const written = (session.topOnly ? exp.chord.slice(-1) : exp.chord).map((c) => c.written);
    const done = session.gotPitches.map((p) => p - inst.writtenOffset);
    const f = renderFingering(chordFingering(inst, written), done);
    $('fingering').innerHTML = f.svg;
    $('fingering-caption').textContent = f.caption;
  } else {
    $('fingering').innerHTML = '';
    $('fingering-caption').textContent = '';
  }

  if (session.done) (session instanceof TimedSession ? showTimedSummary : showSummary)();
}

function showSummary() {
  const s = state.session.summary();
  setFeedback(
    `Finished! ${s.firstTry} of ${s.total} notes right first time` +
    `${s.corrected ? `, ${s.corrected} after a retry` : ''}${s.skipped ? `, ${s.skipped} skipped` : ''}.`,
    'good',
  );
}

function showTimedSummary() {
  const s = state.session.summary();
  let text = `Finished! ${s.correct} of ${s.total} notes right`;
  if (s.correct) text += ` (${s.onTime} on time, ${s.early} early, ${s.late} late)`;
  text += `; ${s.wrong} wrong, ${s.missed} missed`;
  if (s.extras) text += `, ${s.extras} extra`;
  setFeedback(`${text}.`, s.correct === s.total ? 'good' : '');
}

function setFeedback(text, kind = '') {
  const el = $('feedback');
  el.textContent = text;
  el.className = `feedback ${kind}`;
}

function showError(msg) {
  setFeedback(msg, 'bad');
}

// ---------- Playing ----------

/** Handle a played note (sounding MIDI pitch) from any input source. */
function handleNote(sounding, source = 'keys') {
  if (state.play) { handleTimedNote(sounding, source); return; }
  const { session } = state;
  if (!session || session.done || session instanceof TimedSession) return;
  const inst = state.instrument;
  const written = sounding - inst.writtenOffset;
  const remaining = session.remaining; // before this note is counted
  const result = session.play(sounding);
  const name = noteName(written, state.notation.preferFlats);
  const playedEl = $('played-name');
  playedEl.textContent = name;
  playedEl.className = `readout-note ${result === 'wrong' ? 'wrong' : 'correct'}`;
  $('played-sub').textContent = inst.writtenOffset !== 0 ? `sounds as ${noteName(sounding, state.notation.preferFlats)}` : '';

  if (result === 'wrong') {
    state.played = { written, correct: false };
    setFeedback(`✗ ${name} — ${wrongHint(sounding, remaining)}.`, 'bad');
  } else {
    state.played = null;
    setFeedback(result === 'partial' ? `✓ ${name} — ${moreToPlay(session.remaining.length)}` : `✓ ${name}`, 'good');
  }
  render();
}

const moreToPlay = (n) => `${n} more note${n === 1 ? '' : 's'} in the chord`;

/** "too high" and so on, measured against the nearest pitch still wanted. */
function wrongHint(sounding, remaining) {
  const near = remaining.reduce((a, b) => (Math.abs(b - sounding) < Math.abs(a - sounding) ? b : a), remaining[0]);
  const diff = sounding - near;
  const hint = Math.abs(diff) % 12 === 0 ? 'right note, wrong octave' : diff > 0 ? 'too high' : 'too low';
  const names = remaining.map((p) => noteName(p - state.instrument.writtenOffset, state.notation.preferFlats)).join(' + ');
  return `${hint}. Looking for ${names}`;
}

let lastDiag = 0;
/** Update the "Microphone check" panel (throttled so numbers stay readable). */
function updateDiagnostics({ rawFreq, clarity = 0, rms = 0, muted }) {
  const now = performance.now();
  if (now - lastDiag < 100) return;
  lastDiag = now;
  const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  const levelPct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
  const levelBar = $('diag-level-bar');
  levelBar.style.width = `${levelPct}%`;
  levelBar.className = `meter-fill ${rms < 0.004 ? 'low' : 'ok'}`;
  $('diag-level').textContent = Number.isFinite(db) ? `${Math.round(db)} dB` : '—';

  const clarityBar = $('diag-clarity-bar');
  clarityBar.style.width = `${Math.round(clarity * 100)}%`;
  clarityBar.className = `meter-fill ${clarity < 0.85 ? 'low' : 'ok'}`;
  $('diag-clarity').textContent = rawFreq ? `${Math.round(clarity * 100)}%` : '—';

  if (rawFreq) {
    const exact = freqToMidi(rawFreq);
    const near = Math.round(exact);
    const cents = Math.round((exact - near) * 100);
    $('diag-freq').textContent = `${rawFreq.toFixed(1)} Hz`;
    $('diag-note').textContent = `${noteName(near)} concert (${cents >= 0 ? '+' : ''}${cents} cents)`;
  } else {
    $('diag-freq').textContent = '—';
    $('diag-note').textContent = '—';
  }

  let msg, kind = 'bad';
  if (muted) { msg = 'Paused while the reference note plays.'; kind = ''; }
  else if (rms < 0.0005) msg = 'No sound is reaching the app. Check the browser’s microphone permission and which input device is selected.';
  else if (rms < 0.004) msg = 'Very quiet. Play louder, move closer, or raise “Mic boost” below.';
  else if (rms > 0.7) msg = 'Very loud — lower “Mic boost” if notes are misread.';
  else if (clarity < 0.85) msg = 'Sound detected, but no clear pitch (noise or talking?). Hold a steady note.';
  else { msg = '✓ Clear pitch detected.'; kind = 'good'; }
  const status = $('diag-status');
  status.textContent = msg;
  status.className = `small diag-status ${kind}`;
}

function onFrame({ midi, cents, ...rest }) {
  if (state.mic) updateDiagnostics(rest);
  const needle = $('tuner-needle');
  if (midi === null) {
    needle.style.opacity = '0.2';
    needle.style.left = '50%';
    $('live-name').textContent = 'Hearing: —';
    return;
  }
  const written = midi - state.instrument.writtenOffset;
  needle.style.opacity = '1';
  needle.style.left = `${50 + Math.max(-50, Math.min(50, cents))}%`;
  const sign = cents > 0 ? '+' : '';
  $('live-name').textContent = `Hearing: ${noteName(written, state.notation?.preferFlats)} (${sign}${cents} cents)`;
}

/** The inputs in use decide whether a chord is judged whole or by its top note; redraw if that changed. */
function syncTopOnly() {
  const session = state.session;
  if (!(session instanceof PracticeSession) || session.topOnly === topOnly()) return;
  session.topOnly = topOnly();
  session.got = new Set(); // pitches already played were judged under the old rule
  render();
}

async function toggleMic() {
  const btn = $('mic-btn');
  if (state.mic) {
    state.mic.stop();
    state.mic = null;
    syncTopOnly();
    btn.textContent = '🎤 Start listening';
    btn.classList.remove('listening');
    $('input-status').textContent = 'Not listening.';
    onFrame({ midi: null });
    $('diag-status').textContent = 'Microphone stopped.';
    $('diag-status').className = 'small diag-status';
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    showError('This browser cannot access a microphone (it needs HTTPS and a modern browser).');
    return;
  }
  const mic = new MicListener({ onFrame, onOnset: (midi) => handleNote(midi, 'mic') });
  mic.setBoostDb(boostDb());
  try {
    await mic.start();
  } catch (e) {
    showError(`Microphone unavailable: ${e.message}`);
    return;
  }
  state.mic = mic;
  syncTopOnly();
  $('diag').open = true;
  $('diag-device').textContent = `Input: ${mic.deviceName} · ${mic.sampleRate} Hz sample rate`;
  btn.textContent = '■ Stop listening';
  btn.classList.add('listening');
  $('input-status').textContent = 'Listening… play the highlighted note.';
}

async function toggleMidi() {
  const btn = $('midi-btn');
  if (state.midiIn) {
    state.midiIn.stop();
    state.midiIn = null;
    syncTopOnly();
    btn.textContent = '🎹 Use MIDI keyboard';
    $('input-status').textContent = 'MIDI keyboard disconnected.';
    return;
  }
  if (!MidiInput.supported) {
    showError('Web MIDI is not supported in this browser (try Chrome or Edge).');
    return;
  }
  const midiIn = new MidiInput({
    onNote: (midi) => handleNote(midi, 'midi'),
    onDevices: (names) => {
      $('input-status').textContent = names.length
        ? `MIDI: ${names.join(', ')}`
        : 'No MIDI keyboard found — plug one in.';
    },
  });
  try {
    await midiIn.start();
  } catch (e) {
    showError(`MIDI access denied: ${e.message}`);
    return;
  }
  state.midiIn = midiIn;
  syncTopOnly();
  btn.textContent = '🎹 Stop MIDI';
}

function hearNote() {
  const exp = state.session?.expected;
  if (!exp) return;
  unlockAudio();
  let ms = 0;
  for (const p of chordTargets(exp, state.session.topOnly)) ms = playTone(p);
  if (state.mic) state.mic.mute(ms + 150);
}

// ---------- Play-along ----------
//
// The song runs on the AudioContext clock. The backing parts, click and the scoring
// all use that one clock, so what you hear and what is judged cannot drift apart.

const micDelayMs = () => {
  const v = Number(store.get('micDelayMs', 100));
  return Number.isFinite(v) ? v : 100;
};

function showMicDelay(ms) {
  $('diag-delay').value = ms;
  $('diag-delay-val').textContent = `${ms} ms`;
}

const playClock = () => getAudioContext().currentTime - state.play.t0;

function startPlay() {
  if (!state.midi || !state.notation || !state.melody.length || state.play) return;
  const ac = unlockAudio(); // must happen inside the tap for iOS
  const { midi, meta } = state;
  const speed = Number($('speed-select').value) || 1;
  const tm = tempoMap(midi.tempos, midi.ppq);
  const sec = (tick) => tm.tickToSeconds(tick) / speed; // seconds on the (slowed) clock
  const span = (n) => sec(n.startTick + n.durTicks) - sec(n.startTick);

  // What the player has to produce, timed. The notation note is kept whole because
  // render() reads its name, written pitch and fingering from `session.expected`.
  const session = new TimedSession(
    state.notation.notes.map((n, i) => ({ ...n, start: sec(state.melody[i].startTick), dur: span(state.melody[i]) })),
    { ignoreOctave: $('ignore-octave').checked, topOnly: topOnly() },
  );

  // What they hear: the other parts (and optionally the melody itself) at concert pitch.
  const parts = listParts(midi);
  const voice = (part, notes, program) => notes.flatMap((n) => (n.pitches ?? [n.pitch]).map((pitch) => ({
    time: sec(n.startTick), pitch, dur: span(n), velocity: n.velocity, timbre: timbreFor(program ?? part.program),
  })));
  const events = [];
  if ($('backing-on').checked) {
    for (const p of parts) if (p.id !== state.partId) events.push(...voice(p, p.notes));
  }
  if ($('guide-on').checked) {
    const mine = getPart(midi, state.partId);
    events.push(...voice(mine, state.melody, mine.program ?? 80));
  }

  const endTick = Math.max(...parts.flatMap((p) => p.notes.map((n) => n.startTick + n.durTicks)));
  const beatSec = sec((midi.ppq * 4) / meta.timeSig.den);
  const countIn = meta.timeSig.num;
  const clicks = [];
  for (let k = 0; k < countIn; k++) clicks.push({ time: -(countIn - k) * beatSec, accent: k === 0 }); // always counted in
  if ($('click-on').checked) {
    for (const b of beatTicks(endTick, midi.ppq, meta.timeSig)) clicks.push({ time: sec(b.tick), accent: b.accent });
  }

  const backing = new Backing(ac);
  const t0 = ac.currentTime + countIn * beatSec + 0.2;
  backing.start({ events, clicks, t0 });

  state.session = session;
  state.played = null;
  state.play = { session, backing, t0, beatSec, countIn, end: sec(endTick) + 0.6, raf: 0, lastIndex: -1, lastCount: null };
  $('play-hint').textContent = state.mic && events.length
    ? 'Tip: wear headphones, or the microphone will hear the backing as well as you.'
    : '';
  // If the browser is still holding sound back a moment later, say so rather than playing silently.
  setTimeout(() => {
    if (state.play && audioState() !== 'running') {
      $('play-hint').textContent = 'The browser is blocking sound. Tap Stop, then Play along again. On an iPad, also check the silent switch and volume.';
    }
  }, 800);
  setFeedback('');
  updatePlayUi();
  render();
  state.play.raf = requestAnimationFrame(playLoop);
}

function playLoop() {
  const p = state.play;
  if (!p) return;
  const now = playClock();
  const version = p.session.version;
  p.session.update(now);
  let redraw = p.session.version !== version;
  if (p.session.index !== p.lastIndex) { // moved on: the ghost note belongs to the old note
    p.lastIndex = p.session.index;
    state.played = null;
    redraw = true;
  }
  if (now < 0) {
    const left = Math.min(p.countIn, Math.ceil(-now / p.beatSec - 1e-6));
    if (left !== p.lastCount) { p.lastCount = left; setFeedback(`Get ready… ${left}`); }
  } else if (p.lastCount !== 0) {
    p.lastCount = 0;
    setFeedback('Play!', 'good');
  }
  if (redraw) render();
  if (now > p.end) { finishPlay(); return; }
  p.raf = requestAnimationFrame(playLoop);
}

/** Judge a played note against the clock, allowing for the delay between playing and hearing it. */
function handleTimedNote(sounding, source) {
  const p = state.play;
  const inst = state.instrument;
  const latency = (source === 'mic' ? micDelayMs() / 1000 : 0) + (getAudioContext().outputLatency || 0);
  const res = p.session.play(sounding, playClock() - latency);
  const written = sounding - inst.writtenOffset;
  const name = noteName(written, state.notation.preferFlats);
  const playedEl = $('played-name');
  playedEl.textContent = name;
  $('played-sub').textContent = inst.writtenOffset !== 0 ? `sounds as ${noteName(sounding, state.notation.preferFlats)}` : '';
  if (res.result === 'extra') { // nothing was due: show it, but don't judge it
    playedEl.className = 'readout-note';
    return;
  }
  playedEl.className = `readout-note ${res.result === 'wrong' ? 'wrong' : 'correct'}`;
  if (res.result === 'partial') {
    state.played = null;
    setFeedback(`✓ ${name} — ${moreToPlay(p.session.remaining(res.index).length)}`, 'good');
  } else if (res.result === 'correct') {
    state.played = null;
    setFeedback(res.timing === 'on time' ? `✓ ${name}` : `✓ ${name} — ${res.timing}`, res.timing === 'on time' ? 'good' : '');
  } else {
    state.played = { written, correct: false };
    setFeedback(`✗ ${name} — ${wrongHint(sounding, p.session.remaining(res.index))}.`, 'bad');
  }
  render();
}

function endTransport() {
  const p = state.play;
  if (!p) return null;
  cancelAnimationFrame(p.raf);
  p.backing.stop();
  state.play = null;
  $('play-hint').textContent = '';
  updatePlayUi();
  return p;
}

/** Abandon a run (the caller decides what to show next). */
function stopPlay() { endTransport(); }

/** The song has ended: keep the results on screen and summarise them. */
function finishPlay() {
  const p = endTransport();
  if (!p) return;
  p.session.update(Infinity); // anything still open can no longer be played
  render();
}

function updatePlayUi() {
  const playing = !!state.play;
  const btn = $('play-btn');
  btn.textContent = playing ? '■ Stop' : '▶ Play along';
  btn.classList.toggle('listening', playing); // reuse the red "stop" look
  for (const id of ['back-btn', 'skip-btn', 'restart-btn', 'hear-btn', 'speed-select', 'backing-on', 'guide-on', 'click-on']) {
    $(id).disabled = playing;
  }
}

/** Step-by-step practice buttons need a step session; after a play-along, start a fresh one. */
function stepSession() {
  if (state.session instanceof TimedSession) rebuild();
  return state.session;
}

function initPlayControls() {
  const toggles = [['backing-on', 'playBacking', '1'], ['guide-on', 'playGuide', '0'], ['click-on', 'playClick', '1']];
  for (const [id, key, def] of toggles) {
    const el = $(id);
    el.checked = store.get(key, def) === '1';
    el.addEventListener('change', () => store.set(key, el.checked ? '1' : '0'));
  }
  const speed = $('speed-select');
  speed.value = store.get('playSpeed', '1');
  if (!speed.value) speed.value = '1';
  speed.addEventListener('change', () => store.set('playSpeed', speed.value));
  $('play-btn').addEventListener('click', () => {
    if (state.play) { stopPlay(); rebuild(); } else startPlay();
  });
  showMicDelay(micDelayMs());
  $('diag-delay').addEventListener('input', (e) => {
    store.set('micDelayMs', e.target.value);
    showMicDelay(Number(e.target.value));
  });
}

// ---------- Wiring ----------

function wire() {
  $('file-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    loadMidi(await file.arrayBuffer(), file.name.replace(/\.midi?$/i, ''));
  });
  $('track-select').addEventListener('change', (e) => selectPart(e.target.value));
  $('oct-up').addEventListener('click', () => { state.octaveShift = Math.min(3, state.octaveShift + 1); rebuild(); });
  $('oct-down').addEventListener('click', () => { state.octaveShift = Math.max(-3, state.octaveShift - 1); rebuild(); });
  const chords = $('chords-on');
  chords.checked = store.get('chords', '1') === '1';
  chords.addEventListener('change', () => {
    store.set('chords', chords.checked ? '1' : '0');
    if (state.partId) selectPart(state.partId);
  });
  updateChordsControl();
  $('ignore-octave').addEventListener('change', (e) => {
    if (state.session) state.session.ignoreOctave = e.target.checked;
  });
  $('mic-btn').addEventListener('click', toggleMic);
  showBoost(boostDb());
  $('diag-boost').addEventListener('input', (e) => {
    const db = Number(e.target.value);
    store.set('micBoostDb', String(db));
    showBoost(db);
    state.mic?.setBoostDb(db);
  });
  $('midi-btn').addEventListener('click', toggleMidi);
  $('hear-btn').addEventListener('click', hearNote);
  $('skip-btn').addEventListener('click', () => { stepSession()?.skip(); state.played = null; setFeedback(''); render(); });
  $('back-btn').addEventListener('click', () => { stepSession()?.back(); state.played = null; setFeedback(''); render(); });
  $('restart-btn').addEventListener('click', () => { stepSession()?.restart(); state.played = null; setFeedback(''); render(); });

  // On-screen piano keys act as an input (handy without a mic or MIDI keyboard).
  $('fingering').addEventListener('click', (e) => {
    const key = e.target.closest('[data-midi]');
    if (!key) return;
    const midi = Number(key.dataset.midi);
    unlockAudio();
    playTone(midi, 0.5);
    if (state.mic) state.mic.mute(650);
    handleNote(midi + state.instrument.writtenOffset);
  });

  if (!MidiInput.supported) $('midi-btn').disabled = true;
}

installAudioUnlock();
initInstrumentSelect();
wire();
initPlayControls();
initSongs();
