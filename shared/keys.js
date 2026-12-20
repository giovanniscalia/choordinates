// Tonalità (key) scelta sull'host e valida per tutta la stanza: tonica + modo.
// bass e arp non suonano note fisse della key: seguono l'accordo di harmony (chords.js).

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

/** Ruoli che seguono l'accordo col dito sul pad e hanno i tasti oct: bass (nota) e arp (pattern). */
export const MELODIC_ROLES = ['bass', 'arp'];
/** Nota più bassa possibile della radice dell'accordo, per ruolo (MIDI): bass E1-D♯2, arp G3-F♯4. */
export const ROOT_FLOOR = { bass: 28, arp: 55 };
/** Spostamento d'ottava consentito (tasti oct sul controller), per ruolo. */
export const OCTAVE_RANGE = { bass: [0, 3], arp: [-1, 1] };
/** Modi selezionabili dall'host (il tasto accanto alla nota alterna major/minor). */
export const KEY_MODES = ['major', 'minor'];

export const validScale = (s) => ({
  tonic: TONICS.includes(s?.tonic) ? s.tonic : DEFAULT_SCALE.tonic,
  mode: MODES[s?.mode] ? s.mode : DEFAULT_SCALE.mode,
});

export const prettyNote = (n) => n.replace('#', '♯').replace(/^([A-G])b/, '$1♭');
export const scaleLabel = (s) => `${prettyNote(s.tonic).toLowerCase()} ${MODES[s.mode].label}`;
