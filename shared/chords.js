// Armonia: i 7 accordi di settima sull'arco, da sinistra a destra, generati dalla key dell'host.
// La tonica è sempre il secondo settore (HOME_INDEX); l'ordine segue le quinte come prima:
// sottodominante, tonica, dominante, poi gli altri gradi.
// `symbol` è letto da Tonal.js, `display` è il nome mostrato (pixel font).
import { Interval, Note } from 'tonal';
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
    return { symbol: root + type, root, type, display: prettyNote(root) + SUFFIX[type], degree };
  });
}

// ---------- bass e arp: seguono l'accordo di harmony ----------
// Senza accordo vale quello di tonica (HOME_INDEX). Il primo settore / la prima nota è sempre la radice.

/** Accordo di riferimento: quello suonato (indice) o, se null, quello di tonica. */
function refChord(scale, chordIndex) {
  const list = chordsFor(scale);
  return list[Number.isInteger(chordIndex) && list[chordIndex] ? chordIndex : HOME_INDEX];
}

/** MIDI della radice dell'accordo nell'ottava sopra `floor`. */
const rootMidi = (c, floor) => floor + ((((Note.chroma(c.root) - floor) % 12) + 12) % 12);

// bass: 3 settori, radice, terza e quinta (del tipo di accordo)
const CHORD_TRIAD = {
  maj7: { notes: ['1P', '3M', '5P'], degrees: ['1', '3', '5'] },
  7: { notes: ['1P', '3M', '5P'], degrees: ['1', '3', '5'] },
  m7: { notes: ['1P', '3m', '5P'], degrees: ['1', '♭3', '5'] },
  m7b5: { notes: ['1P', '3m', '5d'], degrees: ['1', '♭3', '♭5'] },
  dim7: { notes: ['1P', '3m', '5d'], degrees: ['1', '♭3', '♭5'] },
};

// arp: i settori sono pattern, non note. Ogni pattern è una sequenza di indici nelle note
// dell'accordo di settima estese verso l'alto (0 = radice, 1 = terza, 2 = quinta, 3 = settima,
// 4 = radice un'ottava sopra, ...), suonata a sedicesimi e agganciata alla griglia del transport.
export const ARP_PATTERNS = [
  { display: 'up', steps: [0, 1, 2, 3, 4, 5, 6, 7] },
  { display: 'down', steps: [7, 6, 5, 4, 3, 2, 1, 0] },
  { display: 'up-dn', steps: [0, 1, 2, 3, 4, 3, 2, 1] },
  { display: 'pedal', steps: [0, 2, 0, 3, 0, 4, 0, 3] }, // torna sempre sulla radice
  { display: 'skip', steps: [0, 2, 1, 3, 2, 4, 3, 5] },
];
const ARP_TONES = {
  maj7: ['1P', '3M', '5P', '7M'],
  7: ['1P', '3M', '5P', '7m'],
  m7: ['1P', '3m', '5P', '7m'],
  m7b5: ['1P', '3m', '5d', '7m'],
  dim7: ['1P', '3m', '5d', '6M'],
};

/** Settori dell'arco: bass (1 3 5 dell'accordo) o arp (pattern). { display, degree } */
export function melodicNotes(scale, chordIndex, role) {
  if (role === 'arp') return ARP_PATTERNS.map(({ display }) => ({ display, degree: '' }));
  const c = refChord(scale, chordIndex);
  const { notes, degrees } = CHORD_TRIAD[c.type];
  return notes.map((iv, i) => ({ display: prettyNote(Note.simplify(Note.transpose(c.root, iv))), degree: degrees[i] }));
}

/** bass: nota MIDI del settore `index` (radice nell'ottava sopra `floor`, poi terza e quinta). */
export function melodicMidi(scale, chordIndex, index, floor) {
  const c = refChord(scale, chordIndex);
  const semis = CHORD_TRIAD[c.type].notes.map((iv) => Interval.semitones(iv));
  return rootMidi(c, floor) + semis[index % semis.length] + 12 * Math.floor(index / semis.length);
}

/** arp: nota MIDI del pattern `pattern` al sedicesimo `step`, sull'accordo corrente. */
export function arpMidi(scale, chordIndex, pattern, step, floor) {
  const c = refChord(scale, chordIndex);
  const semis = ARP_TONES[c.type].map((iv) => Interval.semitones(iv));
  const steps = (ARP_PATTERNS[pattern] || ARP_PATTERNS[0]).steps;
  const k = steps[step % steps.length];
  return rootMidi(c, floor) + semis[k % semis.length] + 12 * Math.floor(k / semis.length);
}
