import * as Tone from 'tone';
import { chordsFor } from '../../shared/chords.js';
import {
  DEFAULT_BPM, MIN_BPM, MAX_BPM, NEUTRAL_FX, RELEASE_S, FX_RESET_S, CHORD_GLIDE_S, HARMONY_VOICES,
  cutoffFromX, clamp,
} from '../../shared/constants.js';
import { nextVoicing, midiToName } from './voicing.js';
import { MELODIC_ROLES, OCTAVE_RANGE, ROOT_FLOOR, scaleMidi, validScale } from '../../shared/keys.js';
import { createDrumKit } from './drums.js';
import { BASS_PATTERN, DRUM_PARTS, STEPS } from '../../shared/drums.js';

const draw = () => (typeof Tone.getDraw === 'function' ? Tone.getDraw() : Tone.Draw);

// sidechain: di quanto scendono harmony e lead su ogni colpo di cassa (0 = niente, 1 = silenzio)
const DUCK = { harmony: 0.45, lead: 0.25 };
const KICK = DRUM_PARTS.findIndex((d) => d.key === 'kick');

/** Sidechain: il guadagno scende in pochi ms sul colpo di cassa e risale entro circa mezza battuta. */
function pump(chain, time, beat) {
  const g = chain.duck.gain;
  g.cancelAndHoldAtTime(time);
  g.linearRampToValueAtTime(1 - chain.duckDepth, time + 0.01);
  g.setTargetAtTime(1, time + 0.03, beat * 0.18);
}

/** Una voce dell'accordo fatta di più synth che suonano la stessa nota. */
function layeredVoice(synths, output) {
  synths.forEach((sy) => sy.connect(output));
  return {
    synths,
    set portamento(s) { synths.forEach((sy) => { sy.portamento = s; }); },
    triggerAttack(note, time, vel) { synths.forEach((sy) => sy.triggerAttack(note, time, vel)); },
    triggerRelease(time) { synths.forEach((sy) => sy.triggerRelease(time)); },
  };
}

/** Eco in mandata: ping-pong a tempo, ripetizioni filtrate (niente bassi né acuti), sommate in output. */
function echoSend(input, output, { time, feedback, level }) {
  const delay = new Tone.PingPongDelay({ delayTime: time, feedback, wet: 1 });
  const hp = new Tone.Filter({ frequency: 500, type: 'highpass', rolloff: -12 });
  const lp = new Tone.Filter({ frequency: 3200, type: 'lowpass', rolloff: -12 });
  const send = new Tone.Gain(level);
  input.chain(delay, hp, lp, send, output);
  return [delay, hp, lp, send]; // il primo è il delay: va riallineato quando cambia il bpm
}

export class Engine {
  /** cb: { onBeat(beat), onChord(playerId, index|null) } */
  constructor(cb = {}) {
    this.cb = cb;
    this.started = false;
    this.players = new Map(); // id -> { id, role, chain, held, voicing, noteOn }
    this.scale = validScale(null); // key della stanza, decisa sull'host
    this.roster = [];
    this.bpm = DEFAULT_BPM;
    this.step = 0;
    this.drumState = new Map(); // id -> Set di parti accese (vive anche prima dello start)
  }

  async start() {
    if (this.started) return;
    await Tone.start();
    const dest = Tone.getDestination();
    this.bus = new Tone.Gain(1);
    this.limiter = new Tone.Limiter(-2);
    this.bus.chain(this.limiter, dest);

    Tone.Transport.bpm.value = this.bpm;
    // sequencer a sedicesimi: batteria, basso, sidechain + led del beat
    Tone.Transport.scheduleRepeat((time) => {
      const step = this.step++ % STEPS;
      const dur = Tone.Time('16n').toSeconds();
      const kick = this._kickAt(step);
      for (const p of this.players.values()) {
        if (kick && p.chain?.duck) pump(p.chain, time, dur * 4);
        if (p.role === 'drums') p.chain.kit.play(step, time, dur, this.drumState.get(p.id) || []);
        else if (p.role === 'bass') this._bassStep(p, step, time, dur);
      }
      if (step % 4 === 0) draw().schedule(() => this.cb.onBeat?.(step / 4), time);
    }, '16n');
    Tone.Transport.on('stop', () => { this.step = 0; });
    this.started = true;
    this._applyRoster();
  }

  get running() { return Tone.Transport.state === 'started'; }

  toggleTransport() {
    if (!this.started) return false;
    if (this.running) {
      Tone.Transport.stop();
    } else {
      this.step = 0;
      Tone.Transport.start('+0.05');
    }
    return this.running;
  }

  setBpm(b) {
    this.bpm = clamp(Math.round(b), MIN_BPM, MAX_BPM);
    if (this.started) {
      Tone.Transport.bpm.value = this.bpm;
      // le eco sono in valori musicali: si ricalcolano sul nuovo tempo
      const t = Tone.Time('8n.').toSeconds();
      for (const p of this.players.values()) p.chain?.echo?.delayTime.rampTo(t, 0.1);
    }
    return this.bpm;
  }

  setScale(s) { this.scale = validScale(s); }

  // ---------- giocatori ----------
  sync(list) {
    this.roster = list;
    const ids = new Set(list.map((p) => p.id));
    for (const id of this.drumState.keys()) if (!ids.has(id)) this.drumState.delete(id);
    if (this.started) this._applyRoster();
  }

  _applyRoster() {
    const ids = new Set(this.roster.map((p) => p.id));
    for (const [id, p] of this.players) if (!ids.has(id)) { this._dispose(p); this.players.delete(id); }
    for (const info of this.roster) {
      let p = this.players.get(info.id);
      if (p && p.role !== info.role) { this._dispose(p); p = null; }
      if (!p) {
        p = { id: info.id, role: info.role, chain: null, held: false, offAt: null, voicing: null, noteOn: false };
        p.chain = info.role === 'harmony' ? this._harmony()
          : info.role === 'bass' ? this._bass()
          : info.role === 'lead' ? this._lead()
          : info.role === 'drums' ? this._drums() : null;
        this.players.set(info.id, p);
      }
    }
  }

  /** Accordi deep house: per voce una saw appena detunata + un pulse, ognuno col suo filtro che "sboccia"
   *  sull'attacco e si richiude; poi chorus, eco dotted ping-pong filtrata, riverbero e sidechain sul kick. */
  _harmony() {
    const n = NEUTRAL_FX.harmony;
    const mix = new Tone.Gain(1);
    // una voce (due layer) per nota: col portamento ogni voce scivola verso la sua nota nel nuovo accordo
    const voices = Array.from({ length: HARMONY_VOICES }, () => layeredVoice([
      new Tone.MonoSynth({
        oscillator: { type: 'fatsawtooth', count: 2, spread: 14 },
        envelope: { attack: 0.012, decay: 2.2, sustain: 0.7, release: RELEASE_S },
        filter: { type: 'lowpass', rolloff: -24, Q: 2.2 },
        filterEnvelope: { attack: 0.012, decay: 0.7, sustain: 0.3, release: 1.2, baseFrequency: 320, octaves: 3.4 },
        volume: -21,
      }),
      new Tone.MonoSynth({
        oscillator: { type: 'pulse', width: 0.3 },
        envelope: { attack: 0.02, decay: 2.5, sustain: 0.6, release: RELEASE_S },
        filter: { type: 'lowpass', rolloff: -12, Q: 0.7 },
        filterEnvelope: { attack: 0.04, decay: 1.1, sustain: 0.4, release: 1.2, baseFrequency: 450, octaves: 2.2 },
        volume: -27,
      }),
    ], mix));
    const hp = new Tone.Filter({ frequency: 190, type: 'highpass', rolloff: -12 }); // lascia spazio a cassa e basso
    const chorus = new Tone.Chorus({ frequency: 0.6, delayTime: 3, depth: 0.5, spread: 180, wet: 0.45 }).start();
    const vib = new Tone.Vibrato({ frequency: 5.5, depth: 0, type: 'sine' });
    const filter = new Tone.Filter({ frequency: cutoffFromX(n.x), type: 'lowpass', rolloff: -24, Q: 1 });
    const reverb = new Tone.Reverb({ decay: 5, preDelay: 0.025, wet: n.y });
    const duck = new Tone.Gain(1);
    mix.chain(hp, chorus, vib, filter);
    const echo = echoSend(filter, reverb, { time: '8n.', feedback: 0.3, level: 0.16 });
    filter.connect(reverb);
    reverb.chain(duck, this.bus);
    return {
      voices, vib, filter, reverb, duck, duckDepth: DUCK.harmony, echo: echo[0],
      nodes: [...voices.flatMap((v) => v.synths), mix, hp, chorus, vib, filter, ...echo, reverb, duck],
    };
  }

  /** Basso deep house: saw con filtro "pluck" e un sub sinusoidale sotto, corto e rotondo. */
  _bass() {
    const synth = new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.005, decay: 0.3, sustain: 0.6, release: 0.12 },
      filter: { Q: 3, type: 'lowpass', rolloff: -24 },
      filterEnvelope: { attack: 0.005, decay: 0.18, sustain: 0.2, release: 0.2, baseFrequency: 110, octaves: 2.4 },
      volume: -15,
    });
    const sub = new Tone.MonoSynth({
      oscillator: { type: 'sine' },
      envelope: { attack: 0.005, decay: 0.2, sustain: 0.9, release: 0.12 },
      filter: { type: 'lowpass', frequency: 400 },
      filterEnvelope: { baseFrequency: 400, octaves: 0 },
      volume: -11,
    });
    const mix = new Tone.Gain(1);
    synth.connect(mix);
    sub.connect(mix);
    const n = NEUTRAL_FX.bass;
    const filter = new Tone.Filter({ frequency: cutoffFromX(n.x), type: 'lowpass', rolloff: -24, Q: 1 });
    const reverb = new Tone.Reverb({ decay: 2.2, preDelay: 0.01, wet: n.y });
    mix.chain(filter, reverb, this.bus);
    return {
      voices: [{ synth, offset: 0 }, { synth: sub, offset: 0 }],
      filter, reverb, nodes: [synth, sub, mix, filter, reverb],
    };
  }

  /** Basso: sui colpi di BASS_PATTERN, col dito sul pad, suona la nota puntata. Dura fino al colpo dopo. */
  _bassStep(p, step, time, dur) {
    const c = BASS_PATTERN[step];
    if (!p.gate || !p.note || !c || c === '.') return;
    let gap = 1;
    while (gap < STEPS && BASS_PATTERN[(step + gap) % STEPS] === '.') gap++;
    const len = Math.min(gap, 4) * dur * 0.85;
    const midi = this._noteMidi(p, p.note.index, p.note.octave);
    const v = c === 'X' ? 1 : 0.85;
    for (const { synth, offset } of p.chain.voices) synth.triggerAttackRelease(midiToName(midi + offset), len, time, v);
  }

  /** Lead deep house: piano elettrico tipo Rhodes in FM. Un corpo morbido (rapporto 1:1, l'indice di
   *  modulazione cala dopo l'attacco) più un "tine" metallico solo sul transiente; tremolo stereo da suitcase,
   *  un filo di saturazione, eco dotted ping-pong filtrata e un po' di sidechain. Ogni nota nuova viene ribattuta. */
  _lead() {
    const body = new Tone.FMSynth({
      harmonicity: 1,
      modulationIndex: 5,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.004, decay: 1.8, sustain: 0.35, release: 0.7 },
      modulation: { type: 'sine' },
      modulationEnvelope: { attack: 0.002, decay: 0.45, sustain: 0.18, release: 0.5 },
      portamento: 0.015,
      volume: -22,
    });
    const tine = new Tone.FMSynth({
      harmonicity: 7,
      modulationIndex: 2.2,
      oscillator: { type: 'sine' },
      envelope: { attack: 0.002, decay: 0.18, sustain: 0, release: 0.15 },
      modulation: { type: 'sine' },
      modulationEnvelope: { attack: 0.002, decay: 0.08, sustain: 0, release: 0.1 },
      portamento: 0.015,
      volume: -33,
    });
    const mix = new Tone.Gain(1);
    body.connect(mix);
    tine.connect(mix);
    const hp = new Tone.Filter({ frequency: 220, type: 'highpass', rolloff: -12 });
    const warmth = new Tone.Distortion({ distortion: 0.12, oversample: '2x', wet: 0.25 });
    const trem = new Tone.Tremolo({ frequency: 4.2, depth: 0.35, spread: 180 }).start(); // stereo: L e R in controfase
    const n = NEUTRAL_FX.lead;
    const filter = new Tone.Filter({ frequency: cutoffFromX(n.x), type: 'lowpass', rolloff: -24, Q: 0.9 });
    const reverb = new Tone.Reverb({ decay: 3.2, preDelay: 0.02, wet: n.y });
    const duck = new Tone.Gain(1);
    mix.chain(hp, warmth, trem, filter);
    const echo = echoSend(filter, reverb, { time: '8n.', feedback: 0.33, level: 0.18 });
    filter.connect(reverb);
    reverb.chain(duck, this.bus);
    return {
      voices: [{ synth: body, offset: 0 }, { synth: tine, offset: 0 }],
      filter, reverb, duck, duckDepth: DUCK.lead, echo: echo[0], retrigger: true,
      nodes: [body, tine, mix, hp, warmth, trem, filter, ...echo, reverb, duck],
    };
  }

  /** true se in questo step suona una cassa (di un qualsiasi giocatore drums con il kick acceso) */
  _kickAt(step) {
    if (KICK < 0 || DRUM_PARTS[KICK].pattern[step] === '.') return false;
    for (const p of this.players.values()) {
      if (p.role === 'drums' && this.drumState.get(p.id)?.has(KICK)) return true;
    }
    return false;
  }

  _drums() {
    const kit = createDrumKit(this.bus);
    return { kit, nodes: [kit] };
  }

  _dispose(p) {
    try {
      if (p.role === 'harmony' && p.held) p.chain.voices.forEach((v) => v.triggerRelease());
      if (MELODIC_ROLES.includes(p.role)) p.chain.voices.forEach((v) => v.synth.triggerRelease());
    } catch { /* ignore */ }
    if (p.held) this.cb.onChord?.(p.id, null);
    // lascia chiudere la coda di rilascio prima di liberare i nodi
    const nodes = p.chain?.nodes;
    if (nodes) setTimeout(() => nodes.forEach((n) => n.dispose()), (RELEASE_S + 3) * 1000);
  }

  // ---------- messaggi dei controller ----------
  handle(type, msg) {
    if (type === 'drum:set') {
      const parts = (Array.isArray(msg.parts) ? msg.parts : []).filter((i) => DRUM_PARTS[i]);
      this.drumState.set(msg.id, new Set(parts));
      return;
    }
    const p = this.players.get(msg.id);
    if (!p) return;
    switch (type) {
      case 'chord:on': return this._chordOn(p, msg.index);
      case 'chord:off': return this._chordOff(p);
      case 'fx:start': case 'fx': return this._fx(p, msg.x, msg.y);
      case 'fx:end': return this._fxEnd(p);
      case 'shake': return this._shake(p, msg.intensity);
      case 'bass:note': return this._bassNote(p, msg.index, msg.octave);
      default:
    }
  }

  _chordOn(p, index) {
    const chord = p.role === 'harmony' && chordsFor(this.scale)[index];
    if (!chord) return;
    // glide solo se c'è un accordo che suona o sta ancora sfumando: altrimenti attacco secco
    const glide = p.held || (p.offAt !== null && Tone.now() - p.offAt < RELEASE_S);
    const midi = nextVoicing(chord.symbol, p.voicing); // ordinato: la voce k va alla nota più vicina
    p.chain.voices.forEach((v, k) => {
      v.portamento = glide ? CHORD_GLIDE_S : 0;
      if (k < midi.length) v.triggerAttack(midiToName(midi[k]));
      else if (p.held) v.triggerRelease(); // da settima a triade: la quarta voce si spegne
    });
    p.voicing = midi;
    p.held = true;
    this.cb.onChord?.(p.id, index);
  }

  _chordOff(p) {
    if (p.role === 'bass') { p.gate = false; return; } // la nota in corso finisce da sola
    if (MELODIC_ROLES.includes(p.role)) {
      if (p.noteOn) { p.chain.voices.forEach((v) => v.synth.triggerRelease()); p.noteOn = false; }
      return;
    }
    if (p.role !== 'harmony' || !p.held) return;
    p.chain.voices.forEach((v) => v.triggerRelease());
    p.held = false;
    p.offAt = Tone.now();
    this.cb.onChord?.(p.id, null);
  }

  _fx(p, x, y) {
    if (x === undefined) return; // fx:start senza valori
    if (!p.chain?.filter) return; // la batteria non ha effetti
    p.chain.filter.frequency.exponentialRampTo(cutoffFromX(x), 0.05);
    p.chain.reverb.wet.rampTo(y, 0.05);
  }

  _fxEnd(p) {
    if (!p.chain?.filter) return;
    const n = NEUTRAL_FX[p.role];
    p.chain.filter.frequency.exponentialRampTo(cutoffFromX(n.x), FX_RESET_S);
    p.chain.reverb.wet.rampTo(n.y, FX_RESET_S);
  }

  _shake(p, v) {
    if (p.role === 'harmony') p.chain.vib.depth.rampTo(clamp(v, 0, 1) * 0.8, 0.05);
  }

  _noteMidi(p, index, octave) {
    const oct = clamp(Number.isInteger(octave) ? octave : 0, ...OCTAVE_RANGE[p.role]);
    return scaleMidi(this.scale, index, ROOT_FLOOR[p.role]) + 12 * oct;
  }

  /** bass e lead: nota puntata -> nota della pentatonica della key, più lo spostamento d'ottava.
   *  bass: la nota si memorizza e la suona il sequencer a tempo; lead: suona subito. */
  _bassNote(p, index, octave) {
    if (!MELODIC_ROLES.includes(p.role) || !Number.isInteger(index)) return;
    if (p.role === 'bass') { p.note = { index, octave }; p.gate = true; return; }
    const midi = this._noteMidi(p, index, octave);
    if (p.noteOn && midi === p.lastMidi) return; // stessa nota: continua a suonare
    for (const { synth, offset } of p.chain.voices) {
      const note = midiToName(midi + offset);
      // retrigger: ogni nota nuova viene ribattuta (piano elettrico); altrimenti legato
      if (p.noteOn && !p.chain.retrigger) synth.setNote(note); else synth.triggerAttack(note);
    }
    p.lastMidi = midi;
    p.noteOn = true;
  }
}
