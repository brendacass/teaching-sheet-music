// SVG rendering of a single-line staff. Produces markup strings.

import { ACCIDENTAL_GLYPH, keyAlterations, keySignatureGlyphs, spell, staffPosition, noteName } from './music.js';

const GAP = 10;            // distance between staff lines
const STEP = GAP / 2;      // one diatonic step
const BOTTOM = 130;        // y of the bottom staff line
const HEIGHT = 220;

const y = (pos) => BOTTOM - pos * STEP;

const HEAD_SHIFT = 11.6; // a notehead's width: where a displaced head sits beside the stem

function ledgerLines(x, pos, cls, left = 0, right = 0) {
  let out = '';
  const line = (p) => `<line class="${cls}" x1="${x - 11 - left}" x2="${x + 11 + right}" y1="${y(p)}" y2="${y(p)}"/>`;
  for (let p = -2; p >= pos; p -= 2) out += line(p);
  for (let p = 10; p <= pos; p += 2) out += line(p);
  return out;
}

function noteHead(x, pos, hollow, cls) {
  const cy = y(pos);
  return `<ellipse class="${cls} ${hollow ? 'hollow' : ''}" cx="${x}" cy="${cy}" rx="6.4" ry="4.6" transform="rotate(-20 ${x} ${cy})"/>`;
}

/** One stem for the whole chord, from its near head to 35px past its far head, plus flags. */
function stemAndFlags(x, lo, hi, up, type, cls) {
  if (type === 'whole') return '';
  const sx = up ? x + 5.8 : x - 5.8;
  const from = y(up ? lo : hi);
  const tip = up ? y(hi) - 35 : y(lo) + 35;
  let out = `<line class="stem ${cls}" x1="${sx}" x2="${sx}" y1="${from}" y2="${tip}"/>`;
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
  return `<text class="accidental ${cls}" x="${x}" y="${y(pos) + 6}">${glyph}</text>`;
}

/** A rest, drawn from shapes so it sits right whatever musical-symbol font the device has. */
function restShape(x, rest) {
  let out = '';
  switch (rest.type) {
    case 'whole': // a block hanging from the fourth line
      out += `<rect class="rest-fill" x="${x - 6.5}" y="${y(6)}" width="13" height="5"/>`;
      break;
    case 'half': // a block sitting on the middle line
      out += `<rect class="rest-fill" x="${x - 6.5}" y="${y(4) - 5}" width="13" height="5"/>`;
      break;
    case 'quarter': { // the zigzag with a hook
      const t = y(7);
      out += `<path class="rest-line" d="M${x - 3},${t} L${x + 3},${t + 9} L${x - 3},${t + 18} C${x + 4},${t + 20} ${x + 5},${t + 29} ${x},${t + 32} C${x + 4},${t + 24} ${x - 4},${t + 23} ${x - 2},${t + 29}"/>`;
      break;
    }
    default: { // eighth and sixteenth: a slanted stem with one or two flags
      const flags = rest.type === 'sixteenth' ? 2 : 1;
      const top = y(5.5);
      const bottom = y(5.5 - 2 - flags);
      out += `<line class="rest-line" x1="${x + 3.5}" x2="${x - 1.5 - (flags - 1) * 2}" y1="${top}" y2="${bottom}"/>`;
      for (let f = 0; f < flags; f++) {
        const cy = y(5) + f * 10;
        const cx = x - 3.5 - f * 2.2;
        out += `<circle class="rest-fill" cx="${cx}" cy="${cy}" r="2.5"/>`;
        out += `<path class="rest-line thin" d="M${cx + 1},${cy + 1} Q${cx + 6},${cy + 1} ${x + 3.8 - f * 2.2},${cy - 5}"/>`;
      }
    }
  }
  for (let d = 0; d < rest.dots; d++) out += `<circle class="rest-fill" cx="${x + 10 + d * 5}" cy="${y(5)}" r="1.9"/>`;
  return `<g class="rest ${rest.type}" data-rest="true">${out}</g>`;
}

/**
 * Where everything in one note or chord goes, relative to its x. Heads that sit a
 * step or less apart would overlap, so the one further from the stem's far end
 * moves to the other side of the stem. Accidentals stack in columns leftwards,
 * a new column whenever one would touch the one above it.
 * @returns {{ heads:{pos,chord,dx}[], lo, hi, up, accidentals:{pos,glyph,dx}[], left, right, columns }}
 */
function noteGeometry(n, clef) {
  const chord = n.chord || [{ spelled: n.spelled, accidental: n.accidental }];
  const heads = chord
    .map((c) => ({ pos: staffPosition(c.spelled, clef), chord: c, dx: 0 }))
    .sort((p, q) => p.pos - q.pos);
  const lo = heads[0].pos;
  const hi = heads[heads.length - 1].pos;
  const up = 4 - lo > hi - 4; // stem up when the chord sits mostly below the middle line

  // Walk away from the stem's attached end; a head touching the previous one is displaced.
  const order = up ? heads : [...heads].reverse();
  let prev = null;
  for (const h of order) {
    if (prev && Math.abs(h.pos - prev.pos) <= 1 && prev.dx === 0) h.dx = up ? HEAD_SHIFT : -HEAD_SHIFT;
    prev = h;
  }
  const left = heads.some((h) => h.dx < 0) ? HEAD_SHIFT : 0;
  const right = heads.some((h) => h.dx > 0) ? HEAD_SHIFT : 0;

  // Accidentals, highest first; reuse the nearest column that has room.
  const columns = [];
  const accidentals = [];
  for (const h of [...heads].reverse()) {
    if (!h.chord.accidental) continue;
    let col = columns.findIndex((lastPos) => lastPos - h.pos >= 6);
    if (col < 0) col = columns.length;
    columns[col] = h.pos;
    accidentals.push({ pos: h.pos, glyph: h.chord.accidental, dx: -19 - left - col * 10 });
  }
  return { heads, lo, hi, up, accidentals, left, right, columns: columns.length };
}

/**
 * Compute x positions. Leaves room after the current note for the "played" ghost note.
 */
function layout(notation, clef, current) {
  const keyGlyphs = keySignatureGlyphs(notation.keySf, clef);
  let x = 56 + keyGlyphs.length * 11 + 34;
  const xs = [];
  const restXs = [];
  const bars = [];
  const rests = notation.rests || [];
  let lastMeasure = notation.notes.length ? notation.notes[0].measure : 0;
  const crossBar = (measure) => {
    if (measure !== lastMeasure) {
      x += 6;
      bars.push(x);
      x += 18;
      lastMeasure = measure;
    }
  };
  let r = 0;
  const placeRests = (before) => {
    for (; r < rests.length && rests[r].before <= before; r++) {
      crossBar(rests[r].measure);
      x += 10;
      restXs.push(x);
      x += 26 + 14 * Math.sqrt(rests[r].beats);
    }
  };
  if (rests.length && rests[0].before === 0) lastMeasure = rests[0].measure;
  notation.notes.forEach((n, i) => {
    placeRests(i);
    crossBar(n.measure);
    const g = noteGeometry(n, clef);
    if (g.columns) x += 10 * g.columns + g.left;
    x += 10;
    xs.push(x);
    x += 26 + g.right + 14 * Math.sqrt(n.beats);
    if (i === current) x += 34;
  });
  placeRests(Infinity);
  bars.push(x + 6);
  return { xs, restXs, bars, width: x + 40, keyGlyphs };
}

/**
 * @param notation   output of buildNotation()
 * @param state      { clef, current, results:[{status}], played:{written,correct}|null,
 *                     got?: pitches of the current chord already played (drawn green) }
 * @returns {{ svg: string, currentX: number }}
 */
export function renderStaff(notation, state) {
  const { clef, current, results, played, got = [] } = state;
  const { xs, restXs, bars, width, keyGlyphs } = layout(notation, clef, current);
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

  (notation.rests || []).forEach((rest, i) => { s += restShape(restXs[i], rest); });

  notation.notes.forEach((n, i) => {
    const g = noteGeometry(n, clef);
    const x = xs[i];
    const status = i === current ? 'current' : results[i] ? results[i].status : 'pending';
    const cls = `note ${status}`;
    s += `<g class="${cls}" data-index="${i}">`;
    s += ledgerLines(x, g.lo, 'ledger', g.left, g.right) + (g.hi > g.lo ? ledgerLines(x, g.hi, 'ledger', g.left, g.right) : '');
    for (const a of g.accidentals) s += accidentalGlyph(x + a.dx, a.pos, a.glyph, '');
    const hollow = n.type === 'whole' || n.type === 'half';
    for (const h of g.heads) {
      const done = i === current && got.includes(h.chord.sounding);
      s += noteHead(x + h.dx, h.pos, hollow, done ? 'got' : '');
    }
    s += stemAndFlags(x, g.lo, g.hi, g.up, n.type, '');
    for (let d = 0; d < n.dots; d++) {
      const dotted = new Set();
      for (const h of g.heads) {
        const dotPos = h.pos % 2 === 0 ? h.pos + 1 : h.pos; // dots sit in spaces
        if (dotted.has(dotPos)) continue;
        dotted.add(dotPos);
        s += `<circle class="dot" cx="${x + 11 + g.right + d * 5}" cy="${y(dotPos)}" r="1.9"/>`;
      }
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
      s += accidentalGlyph(x - 19, pos, ACCIDENTAL_GLYPH[sp.alter], '');
    }
    s += noteHead(x, pos, false, '');
    s += `<text class="label" x="${x + 4}" y="${HEIGHT - 8}">${noteName(played.written, preferFlats)}</text>`;
    s += '</g>';
  }

  s += '</svg>';
  return { svg: s, currentX: current < xs.length ? xs[current] : width };
}
