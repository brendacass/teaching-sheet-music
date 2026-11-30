// Tick <-> seconds conversion and the beat grid. No DOM dependencies.

/**
 * Build a tick -> seconds converter from a MIDI file's tempo events (tempo changes
 * mid-song are honoured). Without a tempo event at tick 0 the MIDI default of
 * 120 bpm applies.
 * @param {{tick:number, usPerQuarter:number}[]} tempos
 * @param {number} ppq ticks per quarter note
 */
export function tempoMap(tempos, ppq) {
  const segs = [{ tick: 0, sec: 0, us: 500000 }];
  for (const t of [...tempos].sort((a, b) => a.tick - b.tick)) {
    const last = segs[segs.length - 1];
    if (t.tick === last.tick) { last.us = t.usPerQuarter; continue; }
    segs.push({ tick: t.tick, sec: last.sec + ((t.tick - last.tick) * last.us) / 1e6 / ppq, us: t.usPerQuarter });
  }
  return {
    tickToSeconds(tick) {
      let seg = segs[0];
      for (const s of segs) {
        if (s.tick <= tick) seg = s; else break;
      }
      return seg.sec + ((tick - seg.tick) * seg.us) / 1e6 / ppq;
    },
  };
}

/**
 * Ticks of every beat (in the time signature's own beat unit, e.g. eighths in 6/8)
 * from the start up to `endTick`. `accent` marks the first beat of each bar.
 */
export function beatTicks(endTick, ppq, timeSig) {
  const len = (ppq * 4) / timeSig.den;
  const beats = [];
  for (let k = 0; ; k++) {
    const tick = Math.round(k * len);
    if (tick >= endTick) break;
    beats.push({ tick, accent: k % timeSig.num === 0 });
  }
  return beats;
}
