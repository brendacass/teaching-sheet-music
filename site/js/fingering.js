// SVG diagrams for instrument fingerings.

import { GUITAR_STRINGS } from './instruments.js';
import { noteName } from './music.js';

const BLACK_KEYS = new Set([1, 3, 6, 8, 10]);

function piano(key, onKey) {
  const start = Math.floor((key - 6) / 12) * 12; // two octaves, note roughly centred
  const end = start + 24;
  const ww = 26, wh = 110, bw = 16, bh = 68;
  let whites = '', blacks = '', x = 0;
  for (let m = start; m <= end; m++) {
    const black = BLACK_KEYS.has(m % 12);
    const active = m === key ? ' active' : '';
    const attrs = `data-midi="${m}" class="key ${black ? 'black' : 'white'}${active}"`;
    if (black) {
      blacks += `<rect ${attrs} x="${x - bw / 2}" y="0" width="${bw}" height="${bh}" rx="2"/>`;
    } else {
      whites += `<rect ${attrs} x="${x}" y="0" width="${ww}" height="${wh}" rx="3"/>`;
      if (m % 12 === 0) whites += `<text class="key-label" x="${x + ww / 2}" y="${wh - 8}">${noteName(m)}</text>`;
      x += ww;
    }
  }
  return {
    svg: `<svg class="fingering piano" viewBox="-1 -1 ${x + 2} ${wh + 2}" role="img" aria-label="Piano keyboard">${whites}${blacks}</svg>`,
    caption: `Press ${noteName(key)}${key === 60 ? ' (middle C)' : ''}.`,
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

function guitar(positions) {
  const best = positions[0];
  const maxFret = Math.max(5, best.fret + 1);
  const minFret = Math.max(0, maxFret - 5);
  const fretW = 46, strGap = 18, left = 34, top = 16;
  const frets = maxFret - minFret;
  let s = '';
  GUITAR_STRINGS.forEach((st, i) => {
    const sy = top + (5 - i) * strGap; // high e on top
    s += `<line class="string" x1="${left}" x2="${left + frets * fretW}" y1="${sy}" y2="${sy}" style="stroke-width:${1 + (5 - i) * 0.3}"/>`;
    s += `<text class="hole-label" x="${left - 22}" y="${sy + 4}">${st.name}</text>`;
  });
  for (let f = 0; f <= frets; f++) {
    const fx = left + f * fretW;
    const nut = f === 0 && minFret === 0;
    s += `<line class="${nut ? 'nut' : 'fret'}" x1="${fx}" x2="${fx}" y1="${top}" y2="${top + 5 * strGap}"/>`;
    if (f > 0) s += `<text class="hole-label small" x="${fx - fretW / 2}" y="${top + 5 * strGap + 20}">${minFret + f}</text>`;
  }
  const sy = top + (5 - best.string) * strGap;
  if (best.fret === 0) {
    s += `<circle class="hole open marker" cx="${left - 9}" cy="${sy}" r="6"/>`;
  } else {
    const fx = left + (best.fret - minFret - 0.5) * fretW;
    const finger = best.fret <= 4 ? best.fret : '';
    s += `<circle class="hole closed marker" cx="${fx}" cy="${sy}" r="8"/>`;
    if (finger) s += `<text class="finger-num" x="${fx}" y="${sy + 4}">${finger}</text>`;
  }
  const str = GUITAR_STRINGS[best.string].name;
  const where = best.fret === 0 ? `open ${str} string` : `${str} string, fret ${best.fret}`;
  const alt = positions.slice(1, 3).map((p) => `${GUITAR_STRINGS[p.string].name} fret ${p.fret}`).join(', ');
  return {
    svg: `<svg class="fingering guitar" viewBox="0 0 ${left + frets * fretW + 10} ${top + 5 * strGap + 28}" role="img" aria-label="Guitar fretboard">${s}</svg>`,
    caption: `Play ${where}.${alt ? ` Also: ${alt}.` : ''}`,
  };
}

/**
 * @param fingering result of instrument.fingering(written) or null
 * @returns {{ svg: string, caption: string }}
 */
export function renderFingering(fingering) {
  if (!fingering) return { svg: '', caption: 'This note is outside the fingering chart for this instrument.' };
  switch (fingering.kind) {
    case 'piano': return piano(fingering.key, true);
    case 'recorder': return recorder(fingering.holes);
    case 'trumpet': return trumpet(fingering.valves);
    case 'guitar': return guitar(fingering.positions);
    default: return { svg: '', caption: '' };
  }
}
