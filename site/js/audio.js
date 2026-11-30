// Browser input sources: microphone pitch detection, Web MIDI, and a reference tone.

import { detectPitch, NoteTracker } from './pitch.js';
import { freqToMidi, midiToFreq } from './music.js';

let ctx = null;
let micActive = false;

function audioContext() {
  if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
  // iOS Safari also reports 'interrupted' (after a call, a notification or switching apps).
  if (ctx.state !== 'running') ctx.resume().catch(() => { /* needs a tap; unlockAudio() retries */ });
  return ctx;
}

/** The shared AudioContext (created, and resumed if it isn't running, on first use). */
export function getAudioContext() { return audioContext(); }

// --- iOS / iPadOS audio unlock ---------------------------------------------
// Safari only lets audio start from inside a tap, and treats Web Audio like a
// sound effect: the silent switch (or silent mode) mutes it. Setting the audio
// session to "playback" (iOS 16.4+) makes it play like music instead. While the
// microphone is on the session must stay "auto"/play-and-record or input stops.

function setSessionType(type) {
  try {
    if (navigator.audioSession) navigator.audioSession.type = type;
  } catch { /* unsupported */ }
}

/** A 1-sample silent WAV as a data URI (an HTML audio element is the older route onto the media channel). */
function silentWavUrl() {
  const bytes = new Uint8Array(46);
  const v = new DataView(bytes.buffer);
  const tag = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  tag(0, 'RIFF'); v.setUint32(4, 38, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  tag(36, 'data'); v.setUint32(40, 2, true);
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
}

let silentPlayed = false;

/**
 * Call from a tap or click. Creates/resumes the AudioContext, asks iOS to treat the
 * page as media playback, and plays an inaudible sound to fully unlock output.
 * Safe to call repeatedly.
 * @returns {AudioContext}
 */
export function unlockAudio() {
  const ac = audioContext();
  if (!micActive) setSessionType('playback');
  try {
    const src = ac.createBufferSource();
    src.buffer = ac.createBuffer(1, 1, 22050);
    src.connect(ac.destination);
    src.start(0);
  } catch { /* ignore */ }
  if (!silentPlayed) {
    silentPlayed = true;
    try { new Audio(silentWavUrl()).play().catch(() => { silentPlayed = false; }); } catch { silentPlayed = false; }
  }
  return ac;
}

/** Unlock audio on the first tap, and again whenever iOS has suspended it. */
export function installAudioUnlock() {
  const handler = () => { if (!ctx || ctx.state !== 'running') unlockAudio(); };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) document.addEventListener(ev, handler, { passive: true });
}

/** Current output state, for a "why is there no sound?" message. */
export function audioState() { return ctx ? ctx.state : 'none'; }

/**
 * Listens to the microphone and reports per-frame pitch plus discrete onsets.
 * onFrame({ midi, cents, freq, rms }) fires every animation frame while listening.
 * onOnset(midi) fires when a new note is clearly started.
 */
export class MicListener {
  constructor({ onFrame, onOnset, onRelease }) {
    this.onFrame = onFrame;
    this.onOnset = onOnset;
    this.onRelease = onRelease;
    this.tracker = new NoteTracker();
    this.running = false;
    this.mutedUntil = 0;
  }

  async start() {
    const ac = audioContext();
    micActive = true;
    setSessionType('auto'); // let iOS switch to play-and-record while capturing
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (e) { // permission denied: go back to playback-only
      micActive = false;
      setSessionType('playback');
      throw e;
    }
    this.source = ac.createMediaStreamSource(this.stream);
    // Software input gain: some devices (notably iPad/iPhone Safari with voice
    // processing disabled) deliver a much quieter raw signal and offer no
    // system-level mic gain control.
    this.gain = ac.createGain();
    this.gain.gain.value = this.boostLinear ?? 1;
    this.analyser = ac.createAnalyser();
    this.analyser.fftSize = 2048;
    this.source.connect(this.gain).connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.running = true;
    this.tracker.reset();
    const track = this.stream.getAudioTracks()[0];
    this.deviceName = (track && track.label) || 'Microphone';
    this.sampleRate = ac.sampleRate;
    this.loop();
  }

  stop() {
    this.running = false;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.source) this.source.disconnect();
    if (this.gain) this.gain.disconnect();
    this.stream = this.source = this.gain = this.analyser = null;
    micActive = false;
    setSessionType('playback');
  }

  /** Set software input boost in decibels (0 = unchanged). */
  setBoostDb(db) {
    this.boostLinear = 10 ** (db / 20);
    if (this.gain) this.gain.gain.value = this.boostLinear;
  }

  /** Ignore input for a while (e.g. while the reference tone plays through speakers). */
  mute(ms) { this.mutedUntil = performance.now() + ms; }

  loop() {
    if (!this.running) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    const muted = performance.now() < this.mutedUntil;
    const { freq, rawFreq, clarity, rms } = detectPitch(this.buf, ctx.sampleRate);
    let midi = null, cents = 0;
    if (freq && !muted) {
      const exact = freqToMidi(freq);
      midi = Math.round(exact);
      cents = Math.round((exact - midi) * 100);
    }
    this.onFrame({ midi, cents, freq: muted ? null : freq, rawFreq, clarity, rms, muted });
    const ev = this.tracker.update(midi, rms);
    if (ev && ev.type === 'onset') this.onOnset(ev.midi);
    if (ev && ev.type === 'release' && this.onRelease) this.onRelease();
    requestAnimationFrame(() => this.loop());
  }
}

/** Web MIDI keyboard input. Calls onNote(midi) on every note-on. */
export class MidiInput {
  constructor({ onNote, onDevices }) {
    this.onNote = onNote;
    this.onDevices = onDevices;
  }

  static get supported() { return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator; }

  async start() {
    this.access = await navigator.requestMIDIAccess();
    const bind = () => {
      const names = [];
      for (const input of this.access.inputs.values()) {
        input.onmidimessage = (e) => this.handle(e.data);
        names.push(input.name);
      }
      if (this.onDevices) this.onDevices(names);
    };
    this.access.onstatechange = bind;
    bind();
  }

  stop() {
    if (!this.access) return;
    for (const input of this.access.inputs.values()) input.onmidimessage = null;
    this.access.onstatechange = null;
    this.access = null;
  }

  handle([status, note, velocity]) {
    if ((status & 0xf0) === 0x90 && velocity > 0) this.onNote(note);
  }
}

/** Play a short reference tone for a MIDI pitch. Returns its duration in ms. */
export function playTone(midi, seconds = 0.8) {
  const ac = audioContext();
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'triangle';
  osc.frequency.value = midiToFreq(midi);
  const t = ac.currentTime;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.25, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + seconds + 0.05);
  return seconds * 1000;
}
