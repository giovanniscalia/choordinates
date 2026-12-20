import * as Tone from 'tone';

/**
 * Patch: PAD synthwave anni '80, basso REESE e PLUCK per l'arpeggio.
 * Solo sound design: le note le decide l'engine. I parametri principali stanno in PAD_PATCH,
 * REESE_PATCH e PLUCK_PATCH; createPad / createReese / createPluck(opts) accettano override
 * parziali (merge profondo).
 * Volumi in dB, tempi in secondi.
 */

export const PAD_PATCH = {
  voices: 4,
  // polifonico tipo Juno/Jupiter: tre saw detunate per voce
  osc: { type: 'fatsawtooth', count: 3, spread: 20 },
  envelope: { attack: 0.4, decay: 1, sustain: 0.8, release: 1.8 },
  volume: -30, // per voce
  // layer opzionale: quadra un'ottava sotto, molto bassa, per dare corpo (null per toglierlo)
  sub: { type: 'square', volume: -44 },
  // passa-basso 12 dB/oct; è anche il filtro che muove l'asse x del pad di controllo
  filter: { frequency: 2000, rolloff: -12, Q: 1 },
  // movimento lentissimo del cutoff, ±300 Hz attorno ai 2 kHz (espresso in cent, quindi segue il cutoff)
  lfo: { frequency: 0.15, hz: 300 },
  chorus: { frequency: 0.6, delayTime: 3.5, depth: 0.6, wet: 0.5, spread: 180 },
  reverb: { decay: 5, preDelay: 0.03, wet: 0.4 },
  highpass: 100, // lascia spazio a cassa e basso, ma tiene il corpo del sub
};

export const REESE_PATCH = {
  // due saw desintonizzate l'una contro l'altra: il battimento lento è il "respiro" del reese
  saw: {
    oscillator: { type: 'fatsawtooth', count: 2, spread: 24 },
    portamento: 0.06, // legato: tra una nota e l'altra scivola
    envelope: { attack: 0.01, decay: 0.3, sustain: 1, release: 0.18 },
    filter: { type: 'lowpass', rolloff: -24, Q: 2.5 },
    filterEnvelope: { attack: 0.01, decay: 0.4, sustain: 0.55, release: 0.2, baseFrequency: 180, octaves: 2.2 },
    volume: -17,
  },
  // sub sinusoidale alla stessa altezza: tiene il fondo stabile sotto il battimento
  sub: {
    oscillator: { type: 'sine' },
    portamento: 0.06,
    envelope: { attack: 0.01, decay: 0.2, sustain: 1, release: 0.18 },
    filter: { type: 'lowpass', frequency: 300 },
    filterEnvelope: { baseFrequency: 300, octaves: 0 },
    volume: -12,
  },
  // un po' di saturazione per le armoniche, solo sulle saw
  drive: { distortion: 0.35, oversample: '2x', wet: 0.35 },
  // movimento lento del cutoff (in cent, segue il cutoff del pad di controllo)
  lfo: { frequency: 0.2, cents: 500 },
};

export const PLUCK_PATCH = {
  // corpo: onda quadra a larghezza variabile (PWM), pizzicata dal filtro, niente sustain
  body: {
    oscillator: { type: 'pwm', modulationFrequency: 0.35 },
    envelope: { attack: 0.002, decay: 0.22, sustain: 0.08, release: 0.18 },
    filter: { type: 'lowpass', rolloff: -24, Q: 3 },
    filterEnvelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.1, baseFrequency: 500, octaves: 3.2 },
    volume: -21,
  },
  // vetro: sinusoide FM due ottave sopra, solo sull'attacco, per la brillantezza
  glass: {
    harmonicity: 3.5,
    modulationIndex: 6,
    oscillator: { type: 'sine' },
    envelope: { attack: 0.001, decay: 0.12, sustain: 0, release: 0.08 },
    modulationEnvelope: { attack: 0.001, decay: 0.08, sustain: 0, release: 0.05 },
    octave: 2,
    volume: -33,
  },
  highpass: 280, // lascia il basso al reese e il corpo al pad
  delay: { delayTime: '8n.', feedback: 0.38, wet: 0.3 }, // ping-pong: riempie tra una nota e l'altra
  chorus: { frequency: 0.8, delayTime: 3, depth: 0.5, wet: 0.35, spread: 180 },
  reverb: { decay: 3.5, preDelay: 0.02, wet: 0.3 },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) {
  if (!isObj(over)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

/** Una voce del pad: saw detunate + (opzionale) quadra un'ottava sotto. Supporta il portamento. */
function padVoice(P, output) {
  const main = new Tone.Synth({ oscillator: P.osc, envelope: P.envelope, volume: P.volume }).connect(output);
  const sub = P.sub && new Tone.Synth({
    oscillator: { type: P.sub.type }, envelope: P.envelope, volume: P.sub.volume,
  }).connect(output);
  const synths = sub ? [main, sub] : [main];
  const down = (note) => Tone.Frequency(note).transpose(-12).toNote();
  return {
    synths,
    set portamento(s) { synths.forEach((sy) => { sy.portamento = s; }); },
    triggerAttack(note, time, vel) {
      main.triggerAttack(note, time, vel);
      sub?.triggerAttack(down(note), time, vel);
    },
    triggerRelease(time) { synths.forEach((sy) => sy.triggerRelease(time)); },
  };
}

/**
 * PAD: tappeto caldo e senza transiente, stile Juno/Jupiter.
 * voci -> highpass -> lowpass 12 dB (LFO lento) -> vibrato (shake) -> chorus Juno -> hall -> output
 */
export function createPad(opts) {
  const P = merge(PAD_PATCH, opts);
  const mix = new Tone.Gain(1);
  const voices = Array.from({ length: P.voices }, () => padVoice(P, mix));
  const hp = new Tone.Filter({ frequency: P.highpass, type: 'highpass', rolloff: -12 });
  const filter = new Tone.Filter({ type: 'lowpass', ...P.filter });
  // l'LFO va sul detune del filtro: ±hz attorno al cutoff base, convertiti in cent
  const cents = (hz) => 1200 * Math.log2((P.filter.frequency + hz) / P.filter.frequency);
  const lfo = new Tone.LFO({ frequency: P.lfo.frequency, min: cents(-P.lfo.hz), max: cents(P.lfo.hz) }).start();
  lfo.connect(filter.detune);
  const vib = new Tone.Vibrato({ frequency: 5.5, depth: 0, type: 'sine' });
  const chorus = new Tone.Chorus(P.chorus).start();
  const reverb = new Tone.Reverb(P.reverb);
  const output = new Tone.Gain(1);
  mix.chain(hp, filter, vib, chorus, reverb, output);
  return {
    patch: P, voices, filter, lfo, vib, chorus, reverb, output,
    nodes: [...voices.flatMap((v) => v.synths), mix, hp, filter, lfo, vib, chorus, reverb, output],
  };
}

/**
 * REESE: due saw desintonizzate (con drive) + sub sinusoidale, monofonico e legato.
 * saw -> drive -\
 *                 + -> lowpass del pad di controllo (LFO lento) -> output (niente riverbero)
 * sub ---------- /
 */
export function createReese(opts) {
  const P = merge(REESE_PATCH, opts);
  const saw = new Tone.MonoSynth(P.saw);
  const sub = new Tone.MonoSynth(P.sub);
  const drive = new Tone.Distortion(P.drive);
  const mix = new Tone.Gain(1);
  saw.chain(drive, mix);
  sub.connect(mix);
  const filter = new Tone.Filter({ frequency: 1200, type: 'lowpass', rolloff: -24, Q: 1 });
  const lfo = new Tone.LFO({ frequency: P.lfo.frequency, min: -P.lfo.cents, max: P.lfo.cents }).start();
  lfo.connect(filter.detune);
  const output = new Tone.Gain(1);
  mix.chain(filter, output);
  return {
    patch: P,
    voices: [{ synth: saw, offset: 0 }, { synth: sub, offset: 0 }],
    filter, lfo, output,
    nodes: [saw, sub, drive, mix, filter, lfo, output],
  };
}

/**
 * PLUCK per l'arpeggio: PWM pizzicata + un filo di FM "vetro" due ottave sopra.
 * (body + glass) -> highpass -> lowpass del pad di controllo -> chorus -> ping-pong -> reverb -> output
 */
export function createPluck(opts) {
  const P = merge(PLUCK_PATCH, opts);
  const body = new Tone.MonoSynth(P.body);
  const glass = new Tone.FMSynth(P.glass);
  const mix = new Tone.Gain(1);
  body.connect(mix);
  glass.connect(mix);
  const hp = new Tone.Filter({ frequency: P.highpass, type: 'highpass', rolloff: -12 });
  const filter = new Tone.Filter({ frequency: 4000, type: 'lowpass', rolloff: -12, Q: 0.7 });
  const chorus = new Tone.Chorus(P.chorus).start();
  const delay = new Tone.PingPongDelay(P.delay);
  const reverb = new Tone.Reverb(P.reverb);
  const output = new Tone.Gain(1);
  mix.chain(hp, filter, chorus, delay, reverb, output);
  return {
    patch: P,
    voices: [{ synth: body, offset: 0 }, { synth: glass, offset: 12 * P.glass.octave }],
    filter, chorus, echo: delay, reverb, output,
    nodes: [body, glass, mix, hp, filter, chorus, delay, reverb, output],
  };
}
