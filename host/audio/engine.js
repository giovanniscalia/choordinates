import * as Tone from 'tone';
import { chordsFor, melodicMidi } from '../../shared/chords.js';
import {
  DEFAULT_BPM, MIN_BPM, MAX_BPM, NEUTRAL_FX, RELEASE_S, FX_RESET_S, CHORD_GLIDE_S, HARMONY_VOICES,
  cutoffFromX, clamp,
} from '../../shared/constants.js';
import { nextVoicing, midiToName } from './voicing.js';
import { MELODIC_ROLES, OCTAVE_RANGE, ROOT_FLOOR, validScale } from '../../shared/keys.js';
import { createDrumKit } from './drums.js';
import { createPad, createLead } from './patches.js';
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

export class Engine {
  /** cb: { onBeat(beat), onChord(playerId, index|null), onHarmony(index|null) } */
  constructor(cb = {}) {
    this.cb = cb;
    this.started = false;
    this.players = new Map(); // id -> { id, role, chain, held, voicing, noteOn }
    this.scale = validScale(null); // key della stanza, decisa sull'host
    this.chord = null; // ultimo accordo di harmony (resta dopo il rilascio): bass e lead lo seguono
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
    if (!this.roster.some((p) => p.role === 'harmony')) this._setChord(null); // senza harmony: accordo di tonica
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

  /** Pad anni '80 (vedi patches.js) + sidechain sul kick. */
  _harmony() {
    const pad = createPad({ voices: HARMONY_VOICES, filter: { frequency: cutoffFromX(NEUTRAL_FX.harmony.x) } });
    const duck = new Tone.Gain(1);
    pad.output.chain(duck, this.bus);
    return { ...pad, duck, duckDepth: DUCK.harmony, nodes: [...pad.nodes, duck] };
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

  /** Lead supersaw + FM (vedi patches.js) + un po' di sidechain. Ogni nota nuova viene ribattuta
   *  (col portamento della patch), così il filtro dà lo "smack" su ogni attacco. */
  _lead() {
    const lead = createLead();
    lead.filter.frequency.value = cutoffFromX(NEUTRAL_FX.lead.x);
    const duck = new Tone.Gain(1);
    lead.output.chain(duck, this.bus);
    return { ...lead, duck, duckDepth: DUCK.lead, retrigger: true, nodes: [...lead.nodes, duck] };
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
    this._setChord(index);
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
    return melodicMidi(this.scale, this.chord, index, ROOT_FLOOR[p.role]) + 12 * oct;
  }

  /** Cambia l'accordo seguito da bass e lead. Il basso lo prende al colpo dopo (lo suona il sequencer);
   *  il lead, se tiene una nota, scivola col portamento sulla stessa funzione nel nuovo accordo. */
  _setChord(index) {
    const c = Number.isInteger(index) ? index : null;
    if (c === this.chord) return;
    this.chord = c;
    for (const p of this.players.values()) {
      if (p.role !== 'lead' || !p.noteOn || !p.leadNote) continue;
      const midi = this._noteMidi(p, p.leadNote.index, p.leadNote.octave);
      if (midi === p.lastMidi) continue; // nota comune ai due accordi: resta ferma
      for (const { synth, offset } of p.chain.voices) synth.setNote(midiToName(midi + offset));
      p.lastMidi = midi;
    }
    this.cb.onHarmony?.(c);
  }

  /** bass e lead: settore puntato -> nota della pentatonica dell'accordo corrente, più lo spostamento d'ottava.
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
    p.chain.onNote?.();
    p.leadNote = { index, octave };
    p.lastMidi = midi;
    p.noteOn = true;
  }
}
