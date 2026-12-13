// SVG diagrams for instrument fingerings.

import { CLARINET_KEY_NAMES } from './instruments.js';
import { noteName } from './music.js';

const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);

function piano(key, onKey, keys = [key], done = []) {
  const lo = Math.min(...keys), hi = Math.max(...keys);
  const start = Math.floor((lo - 6) / 12) * 12; // two octaves, notes roughly centred
  const end = Math.max(start + 24, Math.ceil((hi + 6) / 12) * 12);
  const ww = 26, wh = 110, bw = 16, bh = 68;
  let whites = '', blacks = '', x = 0;
  for (let m = start; m <= end; m++) {
    const black = BLACK_KEYS.has(m % 12);
    const active = done.includes(m) ? ' got' : keys.includes(m) ? ' active' : '';
    const attrs = `data-midi="${m}" class="key ${black ? 'black' : 'white'}${active}"`;
    if (black) {
      blacks += `<rect ${attrs} x="${x - bw / 2}" y="0" width="${bw}" height="${bh}" rx="2"/>`;
    } else {
      whites += `<rect ${attrs} x="${x}" y="0" width="${ww}" height="${wh}" rx="3"/>`;
      if (m % 12 === 0) whites += `<text class="key-label" x="${x + ww / 2}" y="${wh - 8}">${noteName(m)}</text>`;
      x += ww;
    }
  }
  const names = keys.map((k) => noteName(k)).join(' + ');
  return {
    svg: `<svg class="fingering piano" viewBox="-1 -1 ${x + 2} ${wh + 2}" role="img" aria-label="Piano keyboard">${whites}${blacks}</svg>`,
    caption: `Press ${names}${keys.length === 1 && key === 60 ? ' (middle C)' : ''}.`,
    interactive: !!onKey,
  };
}

function hole(cx, cy, r, value) {
  if (value === 1) return `<circle class="hole closed" cx="${cx}" cy="${cy}" r="${r}"/>`;
  if (value === 0) return `<circle class="hole open" cx="${cx}" cy="${cy}" r="${r}"/>`;
  // half: left half filled
  return `<circle class="hole open" cx="${cx}" cy="${cy}" r="${r}"/>` +
    `<path class="hole closed" d="M${cx},${cy - r} A${r},${r} 0 0 0 ${cx},${cy + r} Z"/>`;
}

// Double holes: value 1 = both covered, 0.5 = big one only, 0 = open.
function doubleHole(cx, cy, value) {
  const big = value >= 0.5 ? 1 : 0;
  const small = value === 1 ? 1 : 0;
  return hole(cx - 4, cy, 9, big) + hole(cx + 11, cy + 1, 4.5, small);
}

function recorder(holes) {
  const [thumb, ...front] = holes;
  const cx = 60;
  let s = `<rect class="body" x="${cx - 24}" y="4" width="48" height="300" rx="20"/>`;
  s += `<rect class="body window" x="${cx - 8}" y="18" width="16" height="10" rx="2"/>`;
  // thumb hole drawn to the left, as seen from behind
  s += hole(16, 62, 9, thumb);
  s += `<text class="hole-label" x="16" y="86">thumb</text>`;
  const ys = [62, 96, 130, 176, 210, 244, 278];
  front.forEach((v, i) => {
    s += i >= 5 ? doubleHole(cx, ys[i], v) : hole(cx, ys[i], 10, v);
    s += `<text class="hole-label" x="${cx + 38}" y="${ys[i] + 4}">${i + 1}</text>`;
  });
  s += `<line class="divider" x1="${cx - 30}" x2="${cx + 30}" y1="153" y2="153"/>`;
  s += `<text class="hole-label small" x="${cx - 46}" y="${120}">LH</text>`;
  s += `<text class="hole-label small" x="${cx - 46}" y="${232}">RH</text>`;
  return {
    svg: `<svg class="fingering recorder" viewBox="0 0 120 312" role="img" aria-label="Recorder fingering">${s}</svg>`,
    caption: thumb === 0.5 ? 'Half-hole the thumb (pinch).' : 'Filled = covered, empty = open.',
  };
}

function clarinet(keys) {
  const on = new Set(keys);
  const cls = (k) => `hole ${on.has(k) ? 'closed' : 'open'}`;
  const key = (k, x, yy, w, h) => `<rect class="${cls(k)}" x="${x}" y="${yy}" width="${w}" height="${h}" rx="4"/>`;
  const label = (x, yy, text, extra = '') => `<text class="hole-label ${extra}" x="${x}" y="${yy}">${text}</text>`;
  const side = (x, yy, text) => `<text class="hole-label small start" x="${x}" y="${yy}">${text}</text>`;
  const cx = 80;
  let s = `<rect class="body" x="${cx - 20}" y="4" width="40" height="332" rx="14"/>`;
  // Back of the instrument: register key and thumb hole, drawn to the left.
  s += key('R', 12, 40, 18, 10) + label(21, 34, 'reg', 'small');
  s += `<circle class="${cls('T')}" cx="21" cy="72" r="9"/>` + label(21, 95, 'thumb', 'small');
  // Throat keys.
  s += key('A', cx - 8, 14, 16, 9) + label(cx - 28, 22, 'A', 'small');
  s += key('Gs', cx + 24, 30, 9, 18) + side(cx + 37, 43, 'G♯');
  // Left hand.
  [['1', 72], ['2', 106], ['3', 140]].forEach(([k, yy]) => {
    s += `<circle class="${cls(k)}" cx="${cx}" cy="${yy}" r="10"/>` + label(cx - 30, yy + 4, k);
  });
  s += key('CsGs', cx + 24, 128, 7, 26) + side(cx + 37, 145, 'C♯/G♯');
  // Left little-finger keys.
  [['LE', 'E/B'], ['LF', 'F/C'], ['LFs', 'F♯/C♯']].forEach(([k, text], i) => {
    s += key(k, 2, 150 + i * 18, 24, 13) + label(42, 160 + i * 18, text, 'small');
  });
  s += `<line class="divider" x1="${cx - 26}" x2="${cx + 26}" y1="192" y2="192"/>`;
  // Right hand.
  [['4', 214], ['5', 248], ['6', 282]].forEach(([k, yy]) => {
    s += `<circle class="${cls(k)}" cx="${cx}" cy="${yy}" r="10"/>` + label(cx - 30, yy + 4, k);
  });
  s += key('EbBb', cx + 24, 200, 7, 26) + side(cx + 37, 217, 'E♭/B♭');
  s += key('RAb', cx + 22, 304, 22, 13) + side(cx + 50, 314, 'A♭/E♭');
  s += label(24, 120, 'LH', 'small') + label(24, 250, 'RH', 'small');

  const holes = ['1', '2', '3', '4', '5', '6'].filter((k) => on.has(k));
  const named = keys.filter((k) => CLARINET_KEY_NAMES[k] && k !== 'T').map((k) => CLARINET_KEY_NAMES[k]);
  const parts = [];
  if (on.has('T')) parts.push('thumb');
  if (holes.length) parts.push(`${holes.length > 1 ? 'holes' : 'hole'} ${holes.join(' ')}`);
  parts.push(...named);
  return {
    svg: `<svg class="fingering clarinet" viewBox="0 0 175 340" role="img" aria-label="Clarinet fingering">${s}</svg>`,
    caption: parts.length ? `Press: ${parts.join(', ')}.` : 'Open G: no keys or holes.',
  };
}

function trumpet(valves) {
  let s = '';
  [1, 2, 3].forEach((v, i) => {
    const x = 30 + i * 60;
    const down = valves.includes(v);
    s += `<rect class="valve-casing" x="${x - 16}" y="34" width="32" height="80" rx="6"/>`;
    s += `<rect class="valve ${down ? 'down' : ''}" x="${x - 12}" y="${down ? 22 : 8}" width="24" height="20" rx="5"/>`;
    s += `<line class="valve-stem" x1="${x}" x2="${x}" y1="${down ? 42 : 28}" y2="40"/>`;
    s += `<text class="hole-label" x="${x}" y="134">${v}</text>`;
  });
  const label = valves.length ? `Press valve${valves.length > 1 ? 's' : ''} ${valves.join(' + ')}.` : 'Open (no valves).';
  return {
    svg: `<svg class="fingering trumpet" viewBox="0 0 180 142" role="img" aria-label="Trumpet valves">${s}</svg>`,
    caption: label,
  };
}

function fretted(strings, positions, chord = null, missing = [], pitches = [], done = []) {
  // A chord shows one marker per pitch; a single note shows its best position.
  const markers = chord ? chord.filter(Boolean) : [positions[0]];
  const n = strings.length;
  const fretted = markers.filter((p) => !p.open).map((p) => p.fret);
  const hiFret = fretted.length ? Math.max(...fretted) : 0;
  const loFret = fretted.length ? Math.min(...fretted) : 0;
  // Show at least 5 frets, enough to see where a short string (banjo 5th) begins,
  // and enough to hold the whole chord shape.
  const span = Math.max(5, ...strings.map((st) => (st.startFret || 0) + 1), hiFret - loFret + 2);
  const maxFret = Math.max(span, hiFret ? hiFret + 1 : 0);
  const minFret = Math.max(0, maxFret - span);
  const fretW = 46, strGap = 18, left = 40, top = 16;
  const frets = maxFret - minFret;
  const fx = (f) => left + (f - minFret) * fretW; // x of a fret wire
  const sy = (i) => top + (n - 1 - i) * strGap;   // lowest-listed string at the bottom
  let s = '';
  for (let f = 0; f <= frets; f++) {
    const nut = f === 0 && minFret === 0;
    s += `<line class="${nut ? 'nut' : 'fret'}" x1="${fx(minFret + f)}" x2="${fx(minFret + f)}" y1="${top}" y2="${sy(0)}"/>`;
    if (f > 0) s += `<text class="hole-label small" x="${fx(minFret + f) - fretW / 2}" y="${sy(0) + 20}">${minFret + f}</text>`;
  }
  strings.forEach((st, i) => {
    const start = Math.max(minFret, st.startFret || 0);
    s += `<line class="string" x1="${fx(start)}" x2="${fx(maxFret)}" y1="${sy(i)}" y2="${sy(i)}" style="stroke-width:${1 + i * 0.25}"/>`;
    if (st.startFret && st.startFret > minFret) {
      s += `<circle class="peg" cx="${fx(st.startFret)}" cy="${sy(i)}" r="3"/>`;
    }
    s += `<text class="hole-label start" x="4" y="${sy(i) + 4}">${st.label}</text>`;
  });
  const isDone = (m) => chord && done.includes(pitches[chord.indexOf(m)]); // already played: drawn green
  for (const m of markers) {
    const st = strings[m.string];
    const got = isDone(m) ? ' got' : '';
    if (m.open) {
      const ox = st.startFret && st.startFret > minFret ? fx(st.startFret) - 10 : left - 9;
      s += `<circle class="hole open marker${got}" cx="${ox}" cy="${sy(m.string)}" r="6"/>`;
    } else {
      const x = fx(m.fret) - fretW / 2;
      s += `<circle class="hole closed marker${got}" cx="${x}" cy="${sy(m.string)}" r="8"/>`;
      if (m.fret <= 4) s += `<text class="finger-num" x="${x}" y="${sy(m.string) + 4}">${m.fret}</text>`;
    }
  }
  const describe = (p) => (p.open ? `open ${strings[p.string].name} string` : `${strings[p.string].name} string, fret ${p.fret}`);
  let caption;
  if (chord) {
    // Name the note each position makes, low to high, so the caption reads against the staff.
    const parts = chord.map((m, i) => (m ? `${noteName(pitches[i])}: ${describe(m)}` : null)).filter(Boolean);
    caption = `Play ${parts.join(' · ')}.`;
    if (missing.length) caption += ` Not playable together on one string each: ${missing.map((w) => noteName(w)).join(', ')}.`;
  } else {
    const alt = positions.slice(1, 3).map(describe).join('; ');
    caption = `Play ${describe(positions[0])}.${alt ? ` Also: ${alt}.` : ''}`;
  }
  return {
    svg: `<svg class="fingering fretted" viewBox="0 0 ${fx(maxFret) + 10} ${sy(0) + 28}" role="img" aria-label="Fretboard">${s}</svg>`,
    caption,
  };
}

/**
 * @param fingering result of instrument.fingering(written) or chordFingering(), or null
 * @param done      piano keys (written pitches) of the chord already played
 * @returns {{ svg: string, caption: string }}
 */
export function renderFingering(fingering, done = []) {
  if (!fingering) return { svg: '', caption: 'This note is outside the fingering chart for this instrument.' };
  switch (fingering.kind) {
    case 'piano': return piano(fingering.key, true, fingering.keys, done);
    case 'recorder': return recorder(fingering.holes);
    case 'clarinet': return clarinet(fingering.keys);
    case 'trumpet': return trumpet(fingering.valves);
    case 'fretted': return fretted(fingering.strings, fingering.positions, fingering.chord, fingering.missing, fingering.pitches, done);
    default: return { svg: '', caption: '' };
  }
}
