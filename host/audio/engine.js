import * as Tone from 'tone';
import { chordsFor } from '../../shared/chords.js';
import {
  DEFAULT_BPM, MIN_BPM, MAX_BPM, NEUTRAL_FX, RELEASE_S, FX_RESET_S, CHORD_GLIDE_S, HARMONY_VOICES,
  cutoffFromX, clamp,
} from '../../shared/constants.js';
import { nextVoicing, midiToName } from './voicing.js';
import { MELODIC_ROLES, OCTAVE_RANGE, ROOT_FLOOR, scaleMidi, validScale } from '../../shared/keys.js';
import { createDrumKit } from './drums.js';
import { DRUM_PARTS, STEPS } from '../../shared/drums.js';

const draw = () => (typeof Tone.getDraw === 'function' ? Tone.getDraw() : Tone.Draw);

export class Engine {
  /** cb: { onBeat(beat), onChord(playerId, index|null) } */
  constructor(cb = {}) {
    this.cb = cb;
    this.started = false;
    this.players = new Map(); // id -> { id, role, genre, chain, held, voicing, noteOn }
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
    // sequencer a sedicesimi: batteria + led del beat
    Tone.Transport.scheduleRepeat((time) => {
      const step = this.step++ % STEPS;
      const dur = Tone.Time('16n').toSeconds();
      for (const p of this.players.values()) {
        if (p.role === 'drums') p.chain.kit.play(step, time, dur, this.drumState.get(p.id) || []);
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
    if (this.started) Tone.Transport.bpm.value = this.bpm;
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
      if (p && (p.role !== info.role || (p.role === 'drums' && p.genre !== info.genre))) { this._dispose(p); p = null; }
      if (!p) {
        p = { id: info.id, role: info.role, genre: info.genre, chain: null, held: false, offAt: null, voicing: null, noteOn: false };
        p.chain = info.role === 'harmony' ? this._harmony()
          : info.role === 'bass' ? this._bass()
          : info.role === 'lead' ? this._lead()
          : info.role === 'drums' ? this._drums(info.genre) : null;
        this.players.set(info.id, p);
      }
    }
  }

  _harmony() {
    const n = NEUTRAL_FX.harmony;
    // una voce monofonica per nota: col portamento ogni voce scivola verso la sua nota nel nuovo accordo
    const mix = new Tone.Gain(1);
    const voices = Array.from({ length: HARMONY_VOICES }, () => new Tone.Synth({
      oscillator: { type: 'fatsawtooth', count: 3, spread: 22 },
      envelope: { attack: 0.08, decay: 0.4, sustain: 0.65, release: RELEASE_S },
      volume: -16,
    }).connect(mix));
    const vib = new Tone.Vibrato({ frequency: 5.5, depth: 0, type: 'sine' });
    const filter = new Tone.Filter({ frequency: cutoffFromX(n.x), type: 'lowpass', rolloff: -24, Q: 1.2 });
    const reverb = new Tone.Reverb({ decay: 3, preDelay: 0.01, wet: n.y });
    mix.chain(vib, filter, reverb, this.bus);
    return { voices, vib, filter, reverb, nodes: [...voices, mix, vib, filter, reverb] };
  }

  _bass() {
    const synth = new Tone.MonoSynth({
      oscillator: { type: 'sawtooth' },
      envelope: { attack: 0.01, decay: 0.25, sustain: 0.7, release: 0.35 },
      filter: { Q: 2, type: 'lowpass', rolloff: -24 },
      filterEnvelope: { attack: 0.01, decay: 0.25, sustain: 0.3, release: 0.5, baseFrequency: 140, octaves: 2.6 },
      portamento: 0.03,
      volume: -10,
    });
    const n = NEUTRAL_FX.bass;
    const filter = new Tone.Filter({ frequency: cutoffFromX(n.x), type: 'lowpass', rolloff: -24, Q: 1 });
    const reverb = new Tone.Reverb({ decay: 2.2, preDelay: 0.01, wet: n.y });
    synth.chain(filter, reverb, this.bus);
    return { voices: [{ synth, offset: 0 }], filter, reverb, nodes: [synth, filter, reverb] };
  }

  /** Lead monofonico in stile Juno: onda PWM + sub-oscillatore un'ottava sotto, chorus, un filo di delay. */
  _lead() {
    const envelope = { attack: 0.012, decay: 0.3, sustain: 0.75, release: 0.45 };
    const main = new Tone.MonoSynth({
      oscillator: { type: 'pwm', modulationFrequency: 0.7 },
      envelope,
      filter: { Q: 2.5, type: 'lowpass', rolloff: -24 },
      filterEnvelope: { attack: 0.005, decay: 0.35, sustain: 0.45, release: 0.5, baseFrequency: 650, octaves: 3.2 },
      portamento: 0.05,
      volume: -17,
    });
    const sub = new Tone.MonoSynth({
      oscillator: { type: 'square' },
      envelope,
      filter: { Q: 0.5, type: 'lowpass', rolloff: -12 },
      filterEnvelope: { attack: 0.005, decay: 0.3, sustain: 0.6, release: 0.5, baseFrequency: 900, octaves: 1 },
      portamento: 0.05,
      volume: -25,
    });
    // chorus "I" del Juno-60: ~0.5 Hz, profondo, stereo pieno
    const chorus = new Tone.Chorus({ frequency: 0.5, delayTime: 3.5, depth: 0.7, spread: 180, wet: 0.6 }).start();
    const delay = new Tone.FeedbackDelay({ delayTime: '8n.', feedback: 0.25, wet: 0.16 });
    main.connect(chorus);
    sub.connect(chorus);
    const n = NEUTRAL_FX.lead;
    const filter = new Tone.Filter({ frequency: cutoffFromX(n.x), type: 'lowpass', rolloff: -24, Q: 1.2 });
    const reverb = new Tone.Reverb({ decay: 3, preDelay: 0.01, wet: n.y });
    chorus.chain(delay, filter, reverb, this.bus);
    return {
      voices: [{ synth: main, offset: 0 }, { synth: sub, offset: -12 }],
      filter, reverb, nodes: [main, sub, chorus, delay, filter, reverb],
    };
  }

  _drums(genre) {
    const kit = createDrumKit(genre, this.bus);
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

  /** bass e lead: nota puntata -> nota della pentatonica della key, più lo spostamento d'ottava */
  _bassNote(p, index, octave) {
    if (!MELODIC_ROLES.includes(p.role) || !Number.isInteger(index)) return;
    const oct = clamp(Number.isInteger(octave) ? octave : 0, ...OCTAVE_RANGE[p.role]);
    const midi = scaleMidi(this.scale, index, ROOT_FLOOR[p.role]) + 12 * oct;
    for (const { synth, offset } of p.chain.voices) {
      const note = midiToName(midi + offset);
      if (p.noteOn) synth.setNote(note); else synth.triggerAttack(note);
    }
    p.noteOn = true;
  }
}
