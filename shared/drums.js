// Batteria (deep house): parti sull'arco (una per settore, da sinistra a destra), ognuna con il suo campione.
// L'arco della batteria ha tanti settori quante sono le parti: per aggiungerne una basta un WAV in
// public/drums/ e una riga qui sotto.
// Ogni pattern è una battuta di 16 sedicesimi:
//   '.' pausa   'x' colpo   'X' accento   'g' ghost (colpo leggero)   'r' rullata (due trentaduesimi)
// choke: le parti dello stesso gruppo si zittiscono a vicenda (il closed hat chiude l'open hat, come in una drum machine).
// I WAV sono tutti livellati a 0 VU: il bilanciamento tra le parti è quello dei file, il codice non lo tocca.
// I campioni sono one-shot: il bpm cambia solo quando partono, non la loro durata o intonazione.

export const STEPS = 16;

export const DRUM_PARTS = [
  { key: 'kick', short: 'kck', name: 'kick', file: 'kick.wav', pattern: 'X...X...X...X...' },
  { key: 'rim', short: 'rim', name: 'rim', file: 'rim.wav', pattern: '....X.......X...' },
  { key: 'ch', short: 'c.h', name: 'c.hat', file: 'ch.wav', pattern: 'x...x...x...x...', choke: 'hat' },
  { key: 'oh', short: 'o.h', name: 'o.hat', file: 'oh.wav', pattern: '..X...X...X...X.', choke: 'hat' },
];

export const DRUM_COUNT = DRUM_PARTS.length;

// Basso: ritmo fisso (3 note per battuta, deep house); la nota la sceglie la bussola.
export const BASS_PATTERN = '..X....x..x.....';
