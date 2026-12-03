// Teoria musicale con Tonal.js: rivolti con conduzione delle voci.
import { Chord, Note } from 'tonal';

const LOW = 48; // C3
const HIGH = 71; // B4

/**
 * Sceglie il rivolto (e l'ottava di ogni nota) più vicino al voicing precedente,
 * nel registro centrale C3-B4. Ritorna note MIDI ordinate.
 */
export function nextVoicing(symbol, prev) {
  const pcs = Chord.get(symbol).notes.map((n) => Note.chroma(n));
  const options = pcs.map((pc) => {
    const list = [];
    for (let m = LOW; m <= HIGH; m++) if (m % 12 === pc) list.push(m);
    return list;
  });
  let best = null;
  let bestCost = Infinity;
  const rec = (i, cur) => {
    if (i === options.length) {
      const v = [...cur].sort((a, b) => a - b);
      const span = v[v.length - 1] - v[0];
      const mean = v.reduce((a, b) => a + b, 0) / v.length;
      let cost = Math.max(0, span - 14) * 3 + Math.abs(mean - 59) * 0.25;
      if (prev?.length) {
        const n = Math.min(v.length, prev.length);
        for (let k = 0; k < n; k++) cost += Math.abs(v[k] - prev[k]);
      }
      if (cost < bestCost) { bestCost = cost; best = v; }
      return;
    }
    for (const m of options[i]) rec(i + 1, [...cur, m]);
  };
  rec(0, []);
  return best;
}

export const midiToName = (m) => Note.fromMidi(m);
