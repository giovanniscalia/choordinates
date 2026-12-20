// Matematica della bussola: normalizzazione, smoothing circolare, isteresi.
import { SECTOR_COUNT } from '../shared/chords.js';
import { HYSTERESIS_DEG, clamp } from '../shared/constants.js';

export const wrap360 = (d) => ((d % 360) + 360) % 360;
/** differenza angolare in [-180, 180) */
export const wrap180 = (d) => wrap360(d + 180) - 180;

/**
 * Heading 0-360 (0 = nord, orario) per iOS e Android. Restituisce null se l'evento non ha dati utili.
 *  - iOS: webkitCompassHeading
 *  - Android: deviceorientationabsolute, heading = 360 - alpha
 */
export function normalizeHeading(event) {
  if (typeof event.webkitCompassHeading === 'number' && !Number.isNaN(event.webkitCompassHeading)) {
    return wrap360(event.webkitCompassHeading);
  }
  if (typeof event.alpha === 'number' && (event.absolute || event.type === 'deviceorientationabsolute')) {
    return wrap360(360 - event.alpha);
  }
  return null;
}

/** Media mobile esponenziale circolare (su seno e coseno: nessun salto 359 -> 0). */
export class CircularEMA {
  constructor() { this.s = null; this.c = null; }
  reset() { this.s = this.c = null; }
  /** @param tau costante di tempo in secondi, @param dt secondi trascorsi */
  update(deg, dt, tau = 0.08) {
    const r = (deg * Math.PI) / 180;
    const k = 1 - Math.exp(-dt / tau);
    if (this.s === null) { this.s = Math.sin(r); this.c = Math.cos(r); }
    else { this.s += (Math.sin(r) - this.s) * k; this.c += (Math.cos(r) - this.c) * k; }
    return this.value;
  }
  get value() { return this.s === null ? null : wrap360((Math.atan2(this.s, this.c) * 180) / Math.PI); }
}

/** Angolo relativo al centro calibrato, limitato a [-90, +90] e mappato su 0-180 (sinistra -> destra). */
export function relativeAngle(heading, center) {
  return clamp(wrap180(heading - center), -90, 90) + 90;
}

/** Selettore di settore con isteresi: serve superare il confine di HYSTERESIS_DEG per cambiare. */
export class SectorTracker {
  constructor(start = 0, count = SECTOR_COUNT) { this.sector = start; this.count = count; }
  /** numero di settori sull'arco: 7 (accordi, batteria) le note dell'accordo (bass) o i pattern (arp) */
  setCount(n) { this.count = n; this.sector = Math.min(this.sector, n - 1); }
  update(angle) {
    const deg = 180 / this.count;
    let s = this.sector;
    while (s < this.count - 1 && angle > (s + 1) * deg + HYSTERESIS_DEG) s++;
    while (s > 0 && angle < s * deg - HYSTERESIS_DEG) s--;
    this.sector = s;
    return s;
  }
}
