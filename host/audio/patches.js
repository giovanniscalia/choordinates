import * as Tone from 'tone';

/**
 * Patch PAD e LEAD ispirate al sound di "Blinding Lights" (synthwave anni '80).
 * Solo sound design: le note le decide l'engine. I parametri principali stanno in PAD_PATCH e
 * LEAD_PATCH; createPad(opts) / createLead(opts) accettano override parziali (merge profondo).
 * Volumi in dB, tempi in secondi.
 */

export const PAD_PATCH = {
  voices: 4,
  // polifonico tipo Juno/Jupiter: tre saw detunate per voce
  osc: { type: 'fatsawtooth', count: 3, spread: 20 },
  envelope: { attack: 0.4, decay: 1, sustain: 0.8, release: 1.8 },
  volume: -30, // per voce: circa -16 dB sotto il lead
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

export const LEAD_PATCH = {
  // LAYER A: corpo analogico, supersaw con "smack" ottonoso del filtro sull'attacco
  a: {
    oscillator: { type: 'fatsawtooth', count: 5, spread: 28 },
    portamento: 0.025,
    envelope: { attack: 0.005, decay: 0.2, sustain: 0.7, release: 0.25 },
    filter: { type: 'lowpass', rolloff: -24, Q: 2 },
    filterEnvelope: { attack: 0, decay: 0.2, sustain: 0.4, release: 0.3, baseFrequency: 1500, octaves: 2 },
    volume: -16,
  },
  // LAYER B: brillantezza FM stile DX7, un'ottava sopra, metallico sull'attacco poi più morbido
  b: {
    harmonicity: 1,
    modulationIndex: 10,
    oscillator: { type: 'sine' },
    modulation: { type: 'sine' },
    envelope: { attack: 0.005, decay: 0.3, sustain: 0.6, release: 0.3 },
    modulationEnvelope: { attack: 0, decay: 0.3, sustain: 0.2, release: 0.3 },
    portamento: 0.025,
    octave: 1,
    level: -6, // rispetto al layer A
  },
  // vibrato ritardato su entrambi i layer
  vibrato: { frequency: 5.2, cents: 12, delay: 0.3, rise: 0.35 },
  // catena comune dopo la somma dei layer
  chorus: { frequency: 1.5, depth: 0.4, wet: 0.3 },
  delay: { delayTime: '8n.', feedback: 0.3, wet: 0.22 },
  reverb: { decay: 3, preDelay: 0.01, wet: 0.28 },
  presence: { frequency: 3000, gain: 2.5, Q: 0.9 },
  compressor: { threshold: -18, ratio: 3, attack: 0.01, release: 0.2 },
  // variante "finale"
  finale: { reverbWet: 0.38, feedback: 0.4, bLevel: -3, fadeFrom: 5000, fadeTo: 1000 },
};

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
function merge(base, over) {
  if (!isObj(over)) return base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) : v;
  return out;
}

/** Porta una proprietà numerica (non automatizzabile) da `from` a `to` con una curva esponenziale. */
function rampProperty(set, from, to, seconds, onDone) {
  const t0 = performance.now();
  const id = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / (seconds * 1000));
    set(from * Math.pow(to / from, k));
    if (k >= 1) { clearInterval(id); onDone?.(); }
  }, 30);
  return () => clearInterval(id);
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
 * LEAD: supersaw ottonosa (A) + FM brillante un'ottava sopra (B), vibrato ritardato su entrambi.
 * (A + B) -> lowpass del pad di controllo -> chorus -> ping-pong -> reverb -> presenza 3 kHz -> compressore -> output
 */
export function createLead(opts) {
  const P = merge(LEAD_PATCH, opts);
  const a = new Tone.MonoSynth(P.a);
  const b = new Tone.FMSynth({ ...P.b, volume: P.a.volume + P.b.level });
  const mix = new Tone.Gain(1);
  a.connect(mix);
  b.connect(mix);

  // vibrato: un LFO in cent sul detune di entrambi i layer; la sua ampiezza sale dopo `delay`
  const vibLfo = new Tone.LFO({ frequency: P.vibrato.frequency, min: -P.vibrato.cents, max: P.vibrato.cents }).start();
  vibLfo.amplitude.value = 0;
  vibLfo.connect(a.detune);
  vibLfo.connect(b.detune);

  const filter = new Tone.Filter({ frequency: 8000, type: 'lowpass', rolloff: -12, Q: 0.5 });
  const chorus = new Tone.Chorus(P.chorus).start();
  const delay = new Tone.PingPongDelay(P.delay);
  const reverb = new Tone.Reverb(P.reverb);
  const presence = new Tone.Filter({ type: 'peaking', ...P.presence });
  const comp = new Tone.Compressor(P.compressor);
  const output = new Tone.Gain(1);
  mix.chain(filter, chorus, delay, reverb, presence, comp, output);

  let stopFade = null;
  const lead = {
    patch: P,
    voices: [{ synth: a, offset: 0 }, { synth: b, offset: 12 * P.b.octave }],
    a, b, vibLfo, filter, chorus, echo: delay, delay, reverb, presence, comp, output,
    nodes: [a, b, mix, vibLfo, filter, chorus, delay, reverb, presence, comp, output],

    /** Da chiamare a ogni nota nuova: il vibrato riparte da zero ed entra dopo `delay` secondi. */
    onNote(time = Tone.now()) {
      const amp = vibLfo.amplitude;
      amp.cancelScheduledValues(time);
      amp.setValueAtTime(0, time);
      amp.setValueAtTime(0, time + P.vibrato.delay);
      amp.linearRampToValueAtTime(1, time + P.vibrato.delay + P.vibrato.rise);
    },

    /** Variante "finale": più riverbero e feedback, ottava sopra più presente. on=false torna alla patch. */
    setFinale(on, seconds = 2) {
      const f = P.finale;
      reverb.wet.rampTo(on ? f.reverbWet : P.reverb.wet, seconds);
      delay.feedback.rampTo(on ? f.feedback : P.delay.feedback, seconds);
      b.volume.rampTo(P.a.volume + (on ? f.bLevel : P.b.level), seconds);
    },

    /** Fade-out: il cutoff del layer A scende lentamente da fadeFrom a fadeTo. */
    fadeOut(seconds = 8) {
      stopFade?.();
      const fe = a.filterEnvelope;
      stopFade = rampProperty((hz) => { fe.baseFrequency = hz; }, P.finale.fadeFrom, P.finale.fadeTo, seconds);
    },

    /** Riporta il cutoff del layer A al valore della patch. */
    resetCutoff() {
      stopFade?.();
      a.filterEnvelope.baseFrequency = P.a.filterEnvelope.baseFrequency;
    },
  };
  const dispose = output.dispose.bind(output);
  output.dispose = () => { stopFade?.(); return dispose(); };
  return lead;
}
