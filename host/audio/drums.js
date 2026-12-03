// Ruolo drums: kit sintetizzato (niente campioni) con timbri che cambiano col genere.
// Il sequencer è nell'engine: a ogni sedicesimo chiama kit.play() con le parti accese dal giocatore.
import * as Tone from 'tone';
import { DRUM_PARTS, GENRES, validGenre } from '../../shared/drums.js';

const BASE = {
  kick: { note: 'A1', decay: 0.45, octaves: 6, pitchDecay: 0.05 },
  snare: { body: 'E3', bodyDecay: 0.12, decay: 0.16, hp: 1500 },
  clap: { bp: 1300, decay: 0.18 },
  hat: { hp: 8000, closed: 0.04, open: 0.32 },
  perc: { note: 'E5', decay: 0.08, octaves: 1.5 },
  tom: { note: 'A2', decay: 0.35, octaves: 2 },
};

// differenze per genere rispetto a BASE
const SOUND = {
  trap: {
    kick: { decay: 1.8, octaves: 4, pitchDecay: 0.1 }, // 808 lungo, accordato sulla tonica (A)
    snare: { decay: 0.2, hp: 2200 },
    hat: { hp: 9500, closed: 0.03 },
    perc: { note: 'D6', decay: 0.04 },
  },
  rnb: {
    kick: { decay: 0.8, octaves: 4 },
    snare: { decay: 0.25, hp: 1200, bodyDecay: 0.18 },
    hat: { hp: 7000, closed: 0.05, open: 0.4 },
    perc: { note: 'A4', decay: 0.12 },
  },
  house: {
    kick: { note: 'G1', decay: 0.4, octaves: 7 },
    clap: { decay: 0.22 },
    hat: { hp: 8500, open: 0.25 },
    perc: { note: 'C5', decay: 0.1, octaves: 2 },
  },
  boombap: {
    kick: { decay: 0.55, octaves: 5 },
    snare: { decay: 0.22, hp: 900, body: 'D3', bodyDecay: 0.15 },
    hat: { hp: 6000, closed: 0.06 },
  },
  techno: {
    kick: { note: 'F1', decay: 0.5, octaves: 8, pitchDecay: 0.03 },
    clap: { bp: 1100, decay: 0.3 },
    hat: { hp: 10000, closed: 0.025, open: 0.2 },
    perc: { note: 'G4', decay: 0.05, octaves: 3 },
  },
  reggaeton: {
    kick: { decay: 0.5, octaves: 5 },
    snare: { decay: 0.12, hp: 2500, body: 'A3' },
    perc: { note: 'A5', decay: 0.1 },
    tom: { note: 'E3', decay: 0.25 },
  },
};

const VEL = { X: 1, x: 0.8, r: 0.65 };

export function createDrumKit(genreKey, output) {
  const genre = validGenre(genreKey);
  const s = Object.fromEntries(
    Object.keys(BASE).map((k) => [k, { ...BASE[k], ...(SOUND[genre]?.[k] || {}) }]),
  );
  const nodes = [];
  const add = (n) => { nodes.push(n); return n; };

  const out = add(new Tone.Gain(Tone.dbToGain(-4))).connect(output);
  const membrane = (o, volume) => add(new Tone.MembraneSynth({
    pitchDecay: o.pitchDecay ?? 0.02,
    octaves: o.octaves ?? 2,
    envelope: { attack: 0.001, decay: o.decay ?? o.bodyDecay, sustain: 0, release: 0.05 },
    volume,
  }));
  const noise = (decay, volume, dest) => add(new Tone.NoiseSynth({
    noise: { type: 'white' },
    envelope: { attack: 0.001, decay, sustain: 0, release: 0.01 },
    volume,
  })).connect(dest);

  const kick = membrane(s.kick, -2).connect(out);

  const snHp = add(new Tone.Filter(s.snare.hp, 'highpass')).connect(out);
  const snNoise = noise(s.snare.decay, -8, snHp);
  const snBody = membrane({ decay: s.snare.bodyDecay }, -10).connect(out);

  const clapBp = add(new Tone.Filter({ frequency: s.clap.bp, type: 'bandpass', Q: 1.4 })).connect(out);
  const clap = noise(s.clap.decay, -4, clapBp);

  const hatHp = add(new Tone.Filter(s.hat.hp, 'highpass')).connect(out);
  const chh = noise(s.hat.closed, -14, hatHp);
  const ohh = noise(s.hat.open, -17, hatHp);

  const perc = membrane(s.perc, -12).connect(out);
  const tom = membrane(s.tom, -8).connect(out);

  const voices = {
    kick: (t, v) => kick.triggerAttackRelease(s.kick.note, s.kick.decay, t, v),
    snare: (t, v) => {
      snNoise.triggerAttackRelease(s.snare.decay, t, v);
      snBody.triggerAttackRelease(s.snare.body, s.snare.bodyDecay, t, v);
    },
    // battito di mani: due colpi brevissimi prima di quello principale
    clap: (t, v) => {
      clap.triggerAttackRelease(0.006, t, v * 0.6);
      clap.triggerAttackRelease(0.006, t + 0.011, v * 0.7);
      clap.triggerAttackRelease(s.clap.decay, t + 0.022, v);
    },
    chh: (t, v) => chh.triggerAttackRelease(s.hat.closed, t, v),
    ohh: (t, v) => ohh.triggerAttackRelease(s.hat.open, t, v),
    perc: (t, v) => perc.triggerAttackRelease(s.perc.note, s.perc.decay, t, v),
    tom: (t, v) => tom.triggerAttackRelease(s.tom.note, s.tom.decay, t, v),
  };

  const patterns = GENRES[genre].patterns;
  return {
    genre,
    /** step 0-15, time audio, dur durata di un sedicesimo (s), active: indici delle parti accese */
    play(step, time, dur, active) {
      for (const i of active) {
        const part = DRUM_PARTS[i];
        const c = part && patterns[part.key]?.[step];
        if (!c || c === '.') continue;
        const v = VEL[c] ?? 0.8;
        voices[part.key](time, v);
        if (c === 'r') voices[part.key](time + dur / 2, v);
      }
    },
    dispose() { nodes.forEach((n) => n.dispose()); },
  };
}
