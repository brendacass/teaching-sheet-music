// SVG rendering of a single-line staff. Produces markup strings.

import { ACCIDENTAL_GLYPH, keyAlterations, keySignatureGlyphs, spell, staffPosition, noteName } from './music.js';

const GAP = 10;            // distance between staff lines
const STEP = GAP / 2;      // one diatonic step
const BOTTOM = 130;        // y of the bottom staff line
const HEIGHT = 220;

const y = (pos) => BOTTOM - pos * STEP;

function ledgerLines(x, pos, cls) {
  let out = '';
  const line = (p) => `<line class="${cls}" x1="${x - 11}" x2="${x + 11}" y1="${y(p)}" y2="${y(p)}"/>`;
  for (let p = -2; p >= pos; p -= 2) out += line(p);
  for (let p = 10; p <= pos; p += 2) out += line(p);
  return out;
}

function noteHead(x, pos, hollow, cls) {
  const cy = y(pos);
  return `<ellipse class="${cls} ${hollow ? 'hollow' : ''}" cx="${x}" cy="${cy}" rx="6.4" ry="4.6" transform="rotate(-20 ${x} ${cy})"/>`;
}

function stemAndFlags(x, pos, type, cls) {
  if (type === 'whole') return '';
  const up = pos < 4;
  const cy = y(pos);
  const sx = up ? x + 5.8 : x - 5.8;
  const tip = up ? cy - 35 : cy + 35;
  let out = `<line class="stem ${cls}" x1="${sx}" x2="${sx}" y1="${cy}" y2="${tip}"/>`;
  const flags = type === 'eighth' ? 1 : type === 'sixteenth' ? 2 : 0;
  for (let i = 0; i < flags; i++) {
    const fy = up ? tip + i * 8 : tip - i * 8;
    const d = up
      ? `M${sx},${fy} c1,8 11,10 9,22 c-1,-8 -5,-12 -9,-14 z`
      : `M${sx},${fy} c1,-8 11,-10 9,-22 c-1,8 -5,12 -9,14 z`;
    out += `<path class="flag ${cls}" d="${d}"/>`;
  }
  return out;
}

function accidentalGlyph(x, pos, glyph, cls) {
  return `<text class="accidental ${cls}" x="${x - 19}" y="${y(pos) + 6}">${glyph}</text>`;
}

/**
 * Compute x positions. Leaves room after the current note for the "played" ghost note.
 */
function layout(notation, clef, current) {
  const keyGlyphs = keySignatureGlyphs(notation.keySf, clef);
  let x = 56 + keyGlyphs.length * 11 + 34;
  const xs = [];
  const bars = [];
  let lastMeasure = notation.notes.length ? notation.notes[0].measure : 0;
  notation.notes.forEach((n, i) => {
    if (n.measure !== lastMeasure) {
      x += 6;
      bars.push(x);
      x += 18;
      lastMeasure = n.measure;
    }
    if (n.accidental) x += 10;
    x += 10;
    xs.push(x);
    x += 26 + 14 * Math.sqrt(n.beats);
    if (i === current) x += 34;
  });
  bars.push(x + 6);
  return { xs, bars, width: x + 40, keyGlyphs };
}

/**
 * @param notation   output of buildNotation()
 * @param state      { clef, current, results:[{status}], played:{written,correct}|null }
 * @returns {{ svg: string, currentX: number }}
 */
export function renderStaff(notation, state) {
  const { clef, current, results, played } = state;
  const { xs, bars, width, keyGlyphs } = layout(notation, clef, current);
  let s = `<svg class="staff" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}" role="img" aria-label="Sheet music">`;

  // Highlight band behind the current note.
  if (current < xs.length) {
    s += `<rect class="current-band" x="${xs[current] - 22}" y="${y(14)}" width="${78}" height="${y(-6) - y(14)}" rx="8"/>`;
  }

  for (let p = 0; p <= 8; p += 2) {
    s += `<line class="staff-line" x1="8" x2="${width - 20}" y1="${y(p)}" y2="${y(p)}"/>`;
  }
  s += `<line class="barline" x1="8" x2="8" y1="${y(8)}" y2="${y(0)}"/>`;

  // Clef.
  s += clef === 'treble'
    ? `<text class="clef" x="12" y="${y(2) + 13}" font-size="56">𝄞</text>`
    : `<text class="clef" x="14" y="${y(6) + 13}" font-size="38">𝄢</text>`;

  // Key signature.
  keyGlyphs.forEach((k, i) => {
    s += `<text class="accidental key" x="${54 + i * 11}" y="${y(k.pos) + 6}">${k.glyph}</text>`;
  });

  // Time signature.
  const tx = 60 + keyGlyphs.length * 11 + 8;
  s += `<text class="timesig" x="${tx}" y="${y(6) + 8}">${notation.timeSig.num}</text>`;
  s += `<text class="timesig" x="${tx}" y="${y(2) + 8}">${notation.timeSig.den}</text>`;

  bars.forEach((bx, i) => {
    const last = i === bars.length - 1;
    s += `<line class="barline" x1="${bx}" x2="${bx}" y1="${y(8)}" y2="${y(0)}"/>`;
    if (last) s += `<line class="barline final" x1="${bx + 5}" x2="${bx + 5}" y1="${y(8)}" y2="${y(0)}"/>`;
  });

  notation.notes.forEach((n, i) => {
    const pos = staffPosition(n.spelled, clef);
    const x = xs[i];
    const status = i === current ? 'current' : results[i] ? results[i].status : 'pending';
    const cls = `note ${status}`;
    s += `<g class="${cls}" data-index="${i}">`;
    s += ledgerLines(x, pos, 'ledger');
    if (n.accidental) s += accidentalGlyph(x, pos, n.accidental, '');
    s += noteHead(x, pos, n.type === 'whole' || n.type === 'half', '');
    s += stemAndFlags(x, pos, n.type, '');
    for (let d = 0; d < n.dots; d++) {
      const dotPos = pos % 2 === 0 ? pos + 1 : pos; // dots sit in spaces
      s += `<circle class="dot" cx="${x + 11 + d * 5}" cy="${y(dotPos)}" r="1.9"/>`;
    }
    if (i === current) {
      s += `<text class="label expected-label" x="${x}" y="${HEIGHT - 26}">${n.name}</text>`;
    }
    s += '</g>';
  });

  // Ghost note: what the player actually played, drawn beside the current note.
  if (played && current < xs.length) {
    const preferFlats = notation.preferFlats;
    const sp = spell(played.written, preferFlats);
    const pos = staffPosition(sp, clef);
    const x = xs[current] + 34;
    const cls = played.correct ? 'played correct' : 'played wrong';
    s += `<g class="${cls}">`;
    s += ledgerLines(x, pos, 'ledger');
    if (sp.alter !== keyAlterations(notation.keySf)[sp.letter]) {
      s += accidentalGlyph(x, pos, ACCIDENTAL_GLYPH[sp.alter], '');
    }
    s += noteHead(x, pos, false, '');
    s += `<text class="label" x="${x + 4}" y="${HEIGHT - 8}">${noteName(played.written, preferFlats)}</text>`;
    s += '</g>';
  }

  s += '</svg>';
  return { svg: s, currentX: current < xs.length ? xs[current] : width };
}
