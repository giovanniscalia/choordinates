// Ruolo drums: campioni one-shot (public/drums/*.wav) messi a tempo dal sequencer.
// Il sequencer è nell'engine: a ogni sedicesimo chiama kit.play() con le parti accese dal giocatore.
import * as Tone from 'tone';
import { DRUM_PARTS } from '../../shared/drums.js';

const VEL = { X: 1, x: 0.8, g: 0.5, r: 0.65 };
// i WAV sono a 0 VU (picchi tra -27 e -14 dBFS): guadagno unico per portarli al livello dei synth
const KIT_GAIN_DB = 8;
const CHOKE_FADE_S = 0.012;

// campioni caricati una volta sola e condivisi da tutti i kit
let buffers = null;
function loadBuffers() {
  if (!buffers) {
    const base = `${import.meta.env.BASE_URL}drums/`;
    buffers = new Tone.ToneAudioBuffers(Object.fromEntries(DRUM_PARTS.map((p) => [p.key, base + p.file])));
  }
  return buffers;
}

export function createDrumKit(output) {
  const bufs = loadBuffers();
  const out = new Tone.Gain(Tone.dbToGain(KIT_GAIN_DB)).connect(output);
  const ringing = new Map(); // gruppo di choke -> ultimo colpo che sta suonando

  // un nuovo buffer source per colpo: i colpi si sovrappongono (code lunghe) e la velocity è il guadagno;
  // nello stesso gruppo di choke il colpo nuovo chiude il precedente con una sfumatura breve
  function hit(part, time, v) {
    if (!bufs.has(part.key)) return;
    const buf = bufs.get(part.key);
    if (!buf.loaded) return; // ancora in caricamento: il colpo si salta
    const src = new Tone.ToneBufferSource({
      url: buf, fadeOut: CHOKE_FADE_S, onended: () => {
        if (ringing.get(part.choke) === src) ringing.delete(part.choke);
        src.dispose();
      },
    }).connect(out);
    if (part.choke) {
      const prev = ringing.get(part.choke);
      if (prev) { try { prev.stop(time); } catch { /* già finito */ } }
      ringing.set(part.choke, src);
    }
    src.start(time, 0, undefined, v);
  }

  return {
    /** step 0-15, time audio, dur durata di un sedicesimo (s), active: indici delle parti accese */
    play(step, time, dur, active) {
      for (const i of active) {
        const part = DRUM_PARTS[i];
        const c = part?.pattern[step];
        if (!c || c === '.') continue;
        const v = VEL[c] ?? 0.8;
        hit(part, time, v);
        if (c === 'r') hit(part, time + dur / 2, v);
      }
    },
    dispose() { out.dispose(); },
  };
}
