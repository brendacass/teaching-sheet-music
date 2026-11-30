import { parseMidi, listParts, extractMelody, defaultPart, songMeta } from './midi.js';
import { buildNotation, chooseClef, freqToMidi, noteName } from './music.js';
import { renderStaff } from './staff.js';
import { renderFingering } from './fingering.js';
import { INSTRUMENTS } from './instruments.js';
import { PracticeSession, autoOctaveShift } from './practice.js';
import { MicListener, MidiInput, playTone } from './audio.js';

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
};

// ---------- Setup ----------

function initInstrumentSelect() {
  const sel = $('instrument-select');
  for (const inst of Object.values(INSTRUMENTS)) {
    sel.add(new Option(inst.name, inst.id, false, inst.id === state.instrument.id));
  }
  sel.addEventListener('change', () => {
    state.instrument = INSTRUMENTS[sel.value];
    store.set('instrument', sel.value);
    state.octaveShift = autoOctaveShift(state.melody.map((n) => n.pitch), state.instrument);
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
  state.melody = extractMelody(state.midi, id);
  state.octaveShift = autoOctaveShift(state.melody.map((n) => n.pitch), state.instrument);
  rebuild();
}

function rebuild() {
  if (!state.midi) return;
  const inst = state.instrument;
  state.notation = buildNotation(state.melody, {
    ppq: state.midi.ppq,
    timeSig: state.meta.timeSig,
    keySf: state.meta.keySf,
    writtenOffset: inst.writtenOffset,
    octaveShift: state.octaveShift,
  });
  state.clef = chooseClef(state.notation.notes.map((n) => n.written), inst.clefs);
  state.session = new PracticeSession(state.notation.notes, { ignoreOctave: $('ignore-octave').checked });
  state.played = null;
  $('played-name').textContent = '—';
  $('played-name').className = 'readout-note';
  $('played-sub').textContent = '';
  $('oct-value').value = state.octaveShift > 0 ? `+${state.octaveShift}` : String(state.octaveShift);
  $('song-title').textContent = state.title;
  const outOfRange = state.notation.notes.filter((n) => n.written < inst.range[0] || n.written > inst.range[1]).length;
  $('song-info').textContent = [
    `${state.notation.notes.length} notes`,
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
  $('expected-sub').textContent = exp && inst.writtenOffset !== 0 ? `sounds as ${exp.soundingName}` : '';
  $('fingering-title').textContent = inst.name;

  if (exp) {
    const f = renderFingering(inst.fingering(exp.written));
    $('fingering').innerHTML = f.svg;
    $('fingering-caption').textContent = f.caption;
  } else {
    $('fingering').innerHTML = '';
    $('fingering-caption').textContent = '';
  }

  if (session.done) showSummary();
}

function showSummary() {
  const s = state.session.summary();
  setFeedback(
    `Finished! ${s.firstTry} of ${s.total} notes right first time` +
    `${s.corrected ? `, ${s.corrected} after a retry` : ''}${s.skipped ? `, ${s.skipped} skipped` : ''}.`,
    'good',
  );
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
function handleNote(sounding) {
  const { session } = state;
  if (!session || session.done) return;
  const inst = state.instrument;
  const written = sounding - inst.writtenOffset;
  const expected = session.expected;
  const result = session.play(sounding);
  const name = noteName(written, state.notation.preferFlats);
  const playedEl = $('played-name');
  playedEl.textContent = name;
  playedEl.className = `readout-note ${result === 'correct' ? 'correct' : 'wrong'}`;
  $('played-sub').textContent = inst.writtenOffset !== 0 ? `sounds as ${noteName(sounding, state.notation.preferFlats)}` : '';

  if (result === 'correct') {
    state.played = null;
    setFeedback(`✓ ${name}`, 'good');
  } else {
    state.played = { written, correct: false };
    const diff = sounding - expected.sounding;
    const hint = Math.abs(diff) % 12 === 0
      ? 'right note, wrong octave'
      : diff > 0 ? 'too high' : 'too low';
    setFeedback(`✗ ${name} — ${hint}. Looking for ${expected.name}.`, 'bad');
  }
  render();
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

async function toggleMic() {
  const btn = $('mic-btn');
  if (state.mic) {
    state.mic.stop();
    state.mic = null;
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
  const mic = new MicListener({ onFrame, onOnset: handleNote });
  mic.setBoostDb(boostDb());
  try {
    await mic.start();
  } catch (e) {
    showError(`Microphone unavailable: ${e.message}`);
    return;
  }
  state.mic = mic;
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
    btn.textContent = '🎹 Use MIDI keyboard';
    $('input-status').textContent = 'MIDI keyboard disconnected.';
    return;
  }
  if (!MidiInput.supported) {
    showError('Web MIDI is not supported in this browser (try Chrome or Edge).');
    return;
  }
  const midiIn = new MidiInput({
    onNote: handleNote,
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
  btn.textContent = '🎹 Stop MIDI';
}

function hearNote() {
  const exp = state.session?.expected;
  if (!exp) return;
  const ms = playTone(exp.sounding);
  if (state.mic) state.mic.mute(ms + 150);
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
  $('skip-btn').addEventListener('click', () => { state.session?.skip(); state.played = null; setFeedback(''); render(); });
  $('back-btn').addEventListener('click', () => { state.session?.back(); state.played = null; setFeedback(''); render(); });
  $('restart-btn').addEventListener('click', () => { state.session?.restart(); state.played = null; setFeedback(''); render(); });

  // On-screen piano keys act as an input (handy without a mic or MIDI keyboard).
  $('fingering').addEventListener('click', (e) => {
    const key = e.target.closest('[data-midi]');
    if (!key) return;
    const midi = Number(key.dataset.midi);
    playTone(midi, 0.5);
    if (state.mic) state.mic.mute(650);
    handleNote(midi + state.instrument.writtenOffset);
  });

  if (!MidiInput.supported) $('midi-btn').disabled = true;
}

initInstrumentSelect();
wire();
initSongs();
