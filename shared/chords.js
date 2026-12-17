// Armonia: i 7 accordi di settima sull'arco, da sinistra a destra, generati dalla key dell'host.
// La tonica è sempre il secondo settore (HOME_INDEX); l'ordine segue le quinte come prima:
// sottodominante, tonica, dominante, poi gli altri gradi.
// `symbol` è letto da Tonal.js, `display` è il nome mostrato (pixel font).
import { Interval, Note } from 'tonal';
import { prettyNote, scaleMidi, scaleNotes, validScale } from './keys.js';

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
    return { symbol: root + type, root, type, display: prettyNote(root) + SUFFIX[type], degree };
  });
}

// ---------- note di bass e lead: una pentatonica per ogni accordo ----------
// I 5 settori dell'arco sono funzioni rispetto all'accordo che suona (il primo è sempre la radice),
// non note fisse della key. Per ogni tipo di accordo: niente note mezzo tono sopra una nota
// dell'accordo (le "avoid note") e tutte dentro la key, per ogni accordo di TABLE major/minor.
// Senza accordo vale quello di tonica (HOME_INDEX): I maj7 e i m7 danno proprio le pentatoniche
// maggiore e minore della key. I modi blues restano sulla loro scala fissa (con la blue note).
const CHORD_PENTA = {
  maj7: { notes: ['1P', '2M', '3M', '5P', '6M'], degrees: ['1', '2', '3', '5', '6'] },
  7: { notes: ['1P', '2M', '3M', '5P', '6M'], degrees: ['1', '2', '3', '5', '6'] },
  m7: { notes: ['1P', '3m', '4P', '5P', '7m'], degrees: ['1', '♭3', '4', '5', '♭7'] },
  m7b5: { notes: ['1P', '3m', '4P', '5d', '7m'], degrees: ['1', '♭3', '4', '♭5', '♭7'] },
  dim7: { notes: ['1P', '2M', '3m', '5d', '6M'], degrees: ['1', '2', '♭3', '♭5', '°7'] },
};
const FOLLOWS_CHORDS = ['major', 'minor'];

/** Accordo di riferimento per bass e lead: quello suonato (indice) o, se null, quello di tonica. */
function refChord(scale, chordIndex) {
  const s = validScale(scale);
  if (!FOLLOWS_CHORDS.includes(s.mode)) return null;
  const list = chordsFor(s);
  return list[Number.isInteger(chordIndex) && list[chordIndex] ? chordIndex : HOME_INDEX];
}

/** Settori dell'arco di bass e lead: { display, degree } x 5, gradi relativi all'accordo. */
export function melodicNotes(scale, chordIndex) {
  const c = refChord(scale, chordIndex);
  if (!c) return scaleNotes(validScale(scale));
  const { notes, degrees } = CHORD_PENTA[c.type];
  return notes.map((iv, i) => ({ display: prettyNote(Note.simplify(Note.transpose(c.root, iv))), degree: degrees[i] }));
}

/** Nota MIDI del settore `index`: radice dell'accordo nell'ottava sopra `floor`, poi la sua pentatonica. */
export function melodicMidi(scale, chordIndex, index, floor) {
  const c = refChord(scale, chordIndex);
  if (!c) return scaleMidi(validScale(scale), index, floor);
  const semis = CHORD_PENTA[c.type].notes.map((iv) => Interval.semitones(iv));
  const n = semis.length;
  const root = floor + ((((Note.chroma(c.root) - floor) % 12) + 12) % 12);
  return root + semis[index % n] + 12 * Math.floor(index / n);
}
