// Batteria: parti sull'arco (una per settore, da sinistra a destra) e pattern per genere.
// Ogni pattern è una battuta di 16 sedicesimi:
//   '.' pausa   'x' colpo   'X' accento   'r' rullata (due trentaduesimi)
import { SECTOR_COUNT } from './chords.js';

export const STEPS = 16;

export const DRUM_PARTS = [
  { key: 'kick', short: 'kck', name: 'kick' },
  { key: 'snare', short: 'snr', name: 'snare' },
  { key: 'clap', short: 'clp', name: 'clap' },
  { key: 'chh', short: 'chh', name: 'c.hat' },
  { key: 'ohh', short: 'ohh', name: 'o.hat' },
  { key: 'perc', short: 'prc', name: 'perc' },
  { key: 'tom', short: 'tom', name: 'tom' },
];

if (DRUM_PARTS.length !== SECTOR_COUNT) {
  console.warn(`[drums] ${DRUM_PARTS.length} parti ma ${SECTOR_COUNT} settori: allinea DRUM_PARTS a SECTOR_COUNT`);
}

export const GENRES = {
  trap: {
    label: 'trap',
    patterns: {
      kick: 'X......x..x.....',
      snare: '........X.......',
      clap: '........x.......',
      chh: 'x.x.x.xrx.x.xrrr',
      ohh: '..............x.',
      perc: '...x.......x..x.',
      tom: '..........x..x.x',
    },
  },
  rnb: {
    label: 'r&b',
    patterns: {
      kick: 'X......x.x......',
      snare: '....X.......X...',
      clap: '............x..x',
      chh: 'x.x.x.x.x.x.x.x.',
      ohh: '.......x.......x',
      perc: '...x..x....x..x.',
      tom: '.............xx.',
    },
  },
  house: {
    label: 'house',
    patterns: {
      kick: 'X...x...X...x...',
      snare: '....x.......x...',
      clap: '....X.......X...',
      chh: 'xx.xxx.xxx.xxx.x',
      ohh: '..x...x...x...x.',
      perc: '...x..x...x..x..',
      tom: '..........x...x.',
    },
  },
  boombap: {
    label: 'boom bap',
    patterns: {
      kick: 'X.......x.x.....',
      snare: '....X.......X...',
      clap: '....x.......x...',
      chh: 'x.x.x.x.x.x.x.x.',
      ohh: '.......x.......x',
      perc: '..x.......x..x..',
      tom: '.............x.x',
    },
  },
  techno: {
    label: 'techno',
    patterns: {
      kick: 'X...X...X...X...',
      snare: '..........x..x.x',
      clap: '....x.......x...',
      chh: 'xx.xxx.xxx.xxx.x',
      ohh: '..X...X...X...X.',
      perc: 'x..x..x...x..x..',
      tom: '...x.....x....x.',
    },
  },
  reggaeton: {
    label: 'reggaeton',
    patterns: {
      kick: 'X...x...X...x...',
      snare: '...x..x....x..x.',
      clap: '......x.......x.',
      chh: 'x.x.x.x.x.x.x.x.',
      ohh: '.......x.......x',
      perc: '..x...x...x...x.',
      tom: '..........x.x.x.',
    },
  },
};

export const GENRE_KEYS = Object.keys(GENRES);
export const DEFAULT_GENRE = 'trap';
export const validGenre = (g) => (GENRES[g] ? g : DEFAULT_GENRE);
