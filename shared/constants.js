// Costanti condivise tra controller, host e server.

export const ROLES = ['harmony', 'bass', 'arp', 'drums'];

export const DEFAULT_BPM = 100;
export const MIN_BPM = 40;
export const MAX_BPM = 220;

// Gesti del pad
export const FX_THRESHOLD_PX = 18; // oltre questa distanza si passa da "selezione" a "effetti"
export const SEND_HZ = 30; // frequenza massima dei valori continui

// Bussola
export const HYSTERESIS_DEG = 4;

// Audio
export const RELEASE_S = 1.5;
export const CHORD_GLIDE_S = 0.07; // glide tra un accordo e il successivo (portamento di ogni voce)
export const HARMONY_VOICES = 4; // triadi e settime
export const FX_RESET_S = 0.6;
export const FILTER_MIN_HZ = 200;
export const FILTER_MAX_HZ = 12000;

/** x (0-1) -> frequenza di taglio, curva esponenziale 200 Hz - 12 kHz */
export const cutoffFromX = (x) =>
  FILTER_MIN_HZ * Math.pow(FILTER_MAX_HZ / FILTER_MIN_HZ, clamp01(x));

// Valori "neutri" degli effetti, per ruolo
export const NEUTRAL_FX = {
  harmony: { x: 0.57, y: 0.4 }, // pad: cutoff ~2 kHz, hall al 40%
  bass: { x: 0.8, y: 0 }, // il basso non ha riverbero: y resta a 0
  arp: { x: 0.72, y: 0.3 }, // ~3.5 kHz: pluck morbido, dietro al pad
  drums: { x: 0.8, y: 0.25 },
};

// Colori degli aghi sull'host (palette ristretta)
export const PLAYER_COLORS = ['#FF5B1A', '#1C1C1C', '#F4F4F1', '#6B6F72'];

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const clamp01 = (v) => clamp(v, 0, 1);
