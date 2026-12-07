// Modulo inferiore: pad tattile con Pointer Events.
// harmony, bass e lead: il tocco suona ciò che la bussola punta, trascinando si passa a filtro (X) e riverbero (Y).
// drums: il tocco accende/spegne la parte puntata.
import { FX_THRESHOLD_PX, clamp01 } from '../shared/constants.js';

const TRAIL_MS = 700;

/** cb: { play(), stop(), fxStart(), fx(x,y), fxEnd(), drumToggle() } */
export function createPad(el, cb) {
  const $ = (id) => el.querySelector(id);
  const cursor = $('#cursor'), xh = $('#xh'), xv = $('#xv');
  const canvas = $('#trail'), ctx = canvas.getContext('2d');

  let role = 'harmony';
  let active = null; // pointerId
  let sx = 0, sy = 0;
  let fxMode = false;
  let trail = [];
  let raf = 0;
  let rect = el.getBoundingClientRect();

  function resize() {
    rect = el.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  new ResizeObserver(resize).observe(el);
  resize();

  function draw() {
    ctx.clearRect(0, 0, rect.width, rect.height);
    const now = performance.now();
    trail = trail.filter((p) => now - p.t < TRAIL_MS);
    ctx.lineCap = 'round';
    ctx.strokeStyle = getComputedStyle(el).getPropertyValue('--c').trim() || '#fff';
    for (let i = 1; i < trail.length; i++) {
      const a = trail[i - 1], b = trail[i];
      ctx.globalAlpha = Math.max(0, 1 - (now - b.t) / TRAIL_MS);
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    raf = trail.length || active !== null ? requestAnimationFrame(draw) : 0;
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };

  function local(e) {
    rect = el.getBoundingClientRect();
    const px = Math.min(rect.width, Math.max(0, e.clientX - rect.left));
    const py = Math.min(rect.height, Math.max(0, e.clientY - rect.top));
    return { px, py, x: clamp01(px / rect.width), y: clamp01(1 - py / rect.height) };
  }

  function place(p) {
    cursor.style.transform = `translate(${p.px}px, ${p.py}px)`;
    xh.style.transform = `translateY(${p.py}px)`;
    xv.style.transform = `translateX(${p.px}px)`;
  }
  function setFxVisual(on) {
    cursor.classList.toggle('fx', on);
    xh.classList.toggle('show', on);
    xv.classList.toggle('show', on);
  }
  function enterFx(p) {
    fxMode = true;
    setFxVisual(true);
    cb.fxStart();
    cb.fx(p.x, p.y);
  }

  el.addEventListener('pointerdown', (e) => {
    if (active !== null) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    active = e.pointerId;
    const p = local(e);
    sx = p.px; sy = p.py; fxMode = false;
    place(p);
    cursor.classList.add('show');
    el.classList.add('touching');
    trail = [{ x: p.px, y: p.py, t: performance.now() }];
    kick();
    if (role === 'drums') cb.drumToggle();
    else cb.play();
  });

  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== active) return;
    e.preventDefault();
    const p = local(e);
    place(p);
    if (role === 'drums') return;
    if (fxMode) trail.push({ x: p.px, y: p.py, t: performance.now() });
    if (!fxMode && Math.hypot(p.px - sx, p.py - sy) > FX_THRESHOLD_PX) enterFx(p);
    else if (fxMode) cb.fx(p.x, p.y);
  });

  function end(e) {
    if (e.pointerId !== active) return;
    active = null;
    cursor.classList.remove('show');
    el.classList.remove('touching');
    if (role !== 'drums') { cb.stop(); if (fxMode) cb.fxEnd(); }
    fxMode = false;
    setFxVisual(false);
  }
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('lostpointercapture', end);
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  return {
    setRole(r) {
      if (active !== null) end({ pointerId: active });
      role = r;
      el.classList.remove('role-harmony', 'role-bass', 'role-lead', 'role-drums');
      el.classList.add(`role-${r}`);
      if (r !== 'drums') $('#padMsg').innerHTML = '';
    },
    /** drums: parte puntata e stato on/off al centro del pad */
    setDrumMessage(name, on) {
      $('#padMsg').innerHTML = `<b class="${on ? 'on' : ''}">${name}</b><small><i>${on ? 'on' : 'off'}</i>tap to toggle</small>`;
    },
  };
}
