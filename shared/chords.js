// Armonia: i 7 accordi di settima sull'arco, da sinistra a destra, generati dalla key dell'host.
// La tonica è sempre il secondo settore (HOME_INDEX); l'ordine segue le quinte come prima:
// sottodominante, tonica, dominante, poi gli altri gradi.
// `symbol` è letto da Tonal.js, `display` è il nome mostrato (pixel font).
import { Note } from 'tonal';
import { prettyNote, validScale } from './keys.js';

// [intervallo dalla tonica, tipo di accordo Tonal, grado]
const TABLE = {
  major: [['4P', 'maj7', 'IV'], ['1P', 'maj7', 'I'], ['5P', '7', 'V'], ['2M', 'm7', 'ii'], ['6M', 'm7', 'vi'], ['3M', 'm7', 'iii'], ['7M', 'm7b5', 'viiø']],
  minor: [['4P', 'm7', 'iv'], ['1P', 'm7', 'i'], ['5P', 'm7', 'v'], ['6m', 'maj7', 'VI'], ['3m', 'maj7', 'III'], ['7m', '7', 'VII'], ['2M', 'm7b5', 'iiø']],
  majblues: [['4P', '7', 'IV7'], ['1P', '7', 'I7'], ['5P', '7', 'V7'], ['2M', 'm7', 'ii7'], ['6M', '7', 'VI7'], ['7m', '7', '♭VII7'], ['4A', 'dim7', '♯iv°7']],
  minblues: [['4P', 'm7', 'iv7'], ['1P', 'm7', 'i7'], ['5P', '7', 'V7'], ['6m', '7', 'VI7'], ['3m', 'maj7', 'III'], ['7m', '7', 'VII'], ['2M', 'm7b5', 'iiø']],
};
const SUFFIX = { maj7: 'maj7', 7: '7', m7: 'm7', dim7: '°7', m7b5: 'ø' };

export const SECTOR_COUNT = 7;
export const SECTOR_DEG = 180 / SECTOR_COUNT;
/** Settore della tonica: punto di partenza dell'ago. */
export const HOME_INDEX = 1;

/** Accordi della scala: [{ symbol, display, degree }] x 7. */
export function chordsFor(scale) {
  const s = validScale(scale);
  return TABLE[s.mode].map(([iv, type, degree]) => {
    const root = Note.simplify(Note.transpose(s.tonic, iv));
    return { symbol: root + type, display: prettyNote(root) + SUFFIX[type], degree };
  });
}
