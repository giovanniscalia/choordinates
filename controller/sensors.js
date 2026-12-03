// Accesso ai sensori: bussola (iOS/Android) e scuotimento (devicemotion).
import { normalizeHeading } from './heading.js';

export function createSensors() {
  const state = { heading: null, headingAt: 0, shakeRaw: 0, shakeAt: 0, active: false };
  let lp = null; // componente lenta (gravità) per il passa-alto

  function onOrientation(e) {
    const h = normalizeHeading(e);
    if (h === null) return;
    state.heading = h;
    state.headingAt = performance.now();
  }

  function onMotion(e) {
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    const mag = Math.hypot(a.x, a.y, a.z);
    if (lp === null) lp = mag;
    lp += (mag - lp) * 0.08; // passa-basso lento = gravità
    const hp = mag - lp; // passa-alto
    state.shakeRaw = Math.min(1, Math.abs(hp) / 14);
    state.shakeAt = performance.now();
  }

  /** Va chiamata da un tap (iOS richiede un gesto). Ritorna 'ok' | 'denied' | 'nodata' | 'insecure'. */
  async function enable() {
    if (!window.isSecureContext) return 'insecure';
    try {
      const DOE = window.DeviceOrientationEvent;
      const DME = window.DeviceMotionEvent;
      const reqs = [];
      if (DOE && typeof DOE.requestPermission === 'function') reqs.push(DOE.requestPermission());
      if (DME && typeof DME.requestPermission === 'function') reqs.push(DME.requestPermission());
      if (reqs.length) {
        const res = await Promise.all(reqs.map((p) => p.catch(() => 'denied')));
        if (res.some((r) => r !== 'granted')) return 'denied';
      }
    } catch {
      return 'denied';
    }
    if (!state.active) {
      if ('ondeviceorientationabsolute' in window) {
        window.addEventListener('deviceorientationabsolute', onOrientation, true);
      } else {
        window.addEventListener('deviceorientation', onOrientation, true);
      }
      window.addEventListener('devicemotion', onMotion, true);
      state.active = true;
    }
    // aspetta il primo dato; senza dati (desktop) si passa al fallback "sim"
    const t0 = performance.now();
    while (performance.now() - t0 < 1200) {
      if (state.heading !== null) return 'ok';
      await new Promise((r) => setTimeout(r, 60));
    }
    return 'nodata';
  }

  return { state, enable };
}
