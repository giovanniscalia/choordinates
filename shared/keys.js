// Tonalità (key) scelta sull'host e valida per tutta la stanza: tonica + modo.
// Qui la scala "melodica" fissa del modo, una sola ottava (pentatonica, o pentatonica + blue note
// nei modi blues). bass e lead la usano solo nei modi blues: in major/minor seguono una pentatonica
// costruita sull'accordo di harmony (melodicNotes/melodicMidi in chords.js). L'ottava la sposta il giocatore.
import { Interval, Note } from 'tonal';

export const TONICS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export const MODES = {
  major: { label: 'major', button: 'maj', notes: ['1P', '2M', '3M', '5P', '6M'], degrees: ['1', '2', '3', '5', '6'] },
  minor: { label: 'minor', button: 'min', notes: ['1P', '3m', '4P', '5P', '7m'], degrees: ['1', '♭3', '4', '5', '♭7'] },
  // pentatonica maggiore + terza minore (blue note)
  majblues: { label: 'maj blues', button: 'maj blues', notes: ['1P', '2M', '3m', '3M', '5P', '6M'], degrees: ['1', '2', '♭3', '3', '5', '6'] },
  // pentatonica minore + quinta diminuita (blue note)
  minblues: { label: 'min blues', button: 'min blues', notes: ['1P', '3m', '4P', '5d', '5P', '7m'], degrees: ['1', '♭3', '4', '♭5', '5', '♭7'] },
};
export const MODE_KEYS = Object.keys(MODES);
export const DEFAULT_SCALE = { tonic: 'A', mode: 'major' };

/** Ruoli che suonano la scala (una nota per settore dell'arco). */
export const MELODIC_ROLES = ['bass', 'lead'];
/** Nota più bassa possibile della tonica, per ruolo (MIDI): bass E1-D♯2, lead C4-B4. */
export const ROOT_FLOOR = { bass: 28, lead: 60 };
/** Spostamento d'ottava consentito (tasti oct sul controller), per ruolo. */
export const OCTAVE_RANGE = { bass: [0, 3], lead: [-2, 2] };
/** Modi selezionabili dall'host (il tasto accanto alla nota alterna major/minor). */
export const KEY_MODES = ['major', 'minor'];

export const validScale = (s) => ({
  tonic: TONICS.includes(s?.tonic) ? s.tonic : DEFAULT_SCALE.tonic,
  mode: MODES[s?.mode] ? s.mode : DEFAULT_SCALE.mode,
});

export const prettyNote = (n) => n.replace('#', '♯').replace(/^([A-G])b/, '$1♭');
export const scaleLabel = (s) => `${prettyNote(s.tonic).toLowerCase()} ${MODES[s.mode].label}`;

/** Note per ottava (5 pentatonica, 6 blues). */
export const notesPerOctave = (s) => MODES[s.mode].notes.length;
/** Settori dell'arco: un'ottava della scala. */
export const scaleSteps = (s) => notesPerOctave(s);

/** Note della scala per l'arco: nome (grafia corretta, es. E♭ in do minore) e grado. */
export function scaleNotes(s) {
  const { notes, degrees } = MODES[s.mode];
  return notes.map((iv, i) => ({ display: prettyNote(Note.simplify(Note.transpose(s.tonic, iv))), degree: degrees[i] }));
}

/** Nota MIDI del settore `index`: tonica nell'ottava sopra `floor`, poi la scala a salire. */
export function scaleMidi(s, index, floor) {
  const semis = MODES[s.mode].notes.map((iv) => Interval.semitones(iv));
  const n = semis.length;
  const pc = Note.chroma(s.tonic);
  const root = floor + ((((pc - floor) % 12) + 12) % 12);
  return root + semis[index % n] + 12 * Math.floor(index / n);
}
