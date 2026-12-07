import '../shared/theme.css';
import './style.css';
import { MSG } from '../shared/messages.js';
import { ROLES, NEUTRAL_FX, SEND_HZ, FX_RESET_S, clamp, clamp01 } from '../shared/constants.js';
import { HOME_INDEX, SECTOR_COUNT, chordsFor } from '../shared/chords.js';
import { DRUM_PARTS, GENRES, GENRE_KEYS, validGenre } from '../shared/drums.js';
import {
  MELODIC_ROLES, OCTAVE_RANGE, validScale, scaleLabel, scaleNotes, scaleSteps,
} from '../shared/keys.js';
import { CircularEMA, SectorTracker, relativeAngle, wrap360 } from './heading.js';
import { createSensors } from './sensors.js';
import { createNet } from './net.js';
import { createDisplay } from '../shared/display.js';
import { createPad } from './pad.js';

const $ = (s) => document.querySelector(s);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};
const AUTO_NAME = /^p\d+$/; // nomi assegnati dal server: p1, p2, ...
// id di questa pagina: alle riconnessioni il server riconosce il telefono e gli lascia lo strumento
const CLIENT_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);

const S = {
  role: 'harmony', name: '', joined: false,
  online: false, host: false, bpm: 100,
  scale: validScale(null), // key decisa dall'host
  sim: false, simHeading: 0, simShake: false,
  center: null, angle: 90, sector: HOME_INDEX,
  holding: false, // dito sul pad (harmony, bass, lead)
  octave: 0, // bass e lead
  fx: { active: false, x: 0, y: 0 }, fxDisp: { ...NEUTRAL_FX.harmony }, fxFrom: null,
  shake: 0, shakeEnv: 0,
  genre: 'trap', drums: new Set(), // parti della batteria accese
  last: { aim: -1, aimKey: '', shake: -1, fx: '' },
};
const melodic = () => MELODIC_ROLES.includes(S.role);

const sensors = createSensors();
const ema = new CircularEMA();
const tracker = new SectorTracker(HOME_INDEX);

// ================= lobby =================
function lobbyMsg(t) {
  $('#lobbyMsg').textContent = t;
  $('#lobbyMsg').hidden = !t;
}

const ROLE_HINT = {
  harmony: 'seventh chords of the key',
  bass: 'low notes, one octave',
  lead: 'melody, juno-style synth',
  drums: 'toggle the kit patterns',
};
ROLES.forEach((r) => {
  const b = document.createElement('button');
  b.className = 'role'; b.dataset.role = r;
  b.innerHTML = `<b>${r}</b><small>${ROLE_HINT[r] || ''}</small>`;
  b.addEventListener('click', () => selectRole(r));
  $('#roles').appendChild(b);
});
function selectRole(r) {
  S.role = r;
  document.querySelectorAll('#roles .role').forEach((b) => b.classList.toggle('sel', b.dataset.role === r));
  $('#genreBlock').hidden = r !== 'drums';
  document.body.dataset.role = r;
  $('#btnEnter').textContent = `join as ${r}`;
}
selectRole('harmony');

GENRE_KEYS.forEach((g) => {
  const b = document.createElement('button');
  b.className = 'btn genre'; b.dataset.genre = g;
  b.textContent = GENRES[g].label;
  b.addEventListener('click', () => selectGenre(g));
  $('#genres').appendChild(b);
});
function selectGenre(g) {
  S.genre = validGenre(g);
  store.set('ss-genre', S.genre);
  document.querySelectorAll('#genres .genre').forEach((b) => b.classList.toggle('sel', b.dataset.genre === S.genre));
}
selectGenre(store.get('ss-genre'));

// nome: quello scelto a mano resta salvato, altrimenti il primo libero (p1, p2, ...)
const savedName = store.get('ss-name');
if (savedName && !AUTO_NAME.test(savedName)) $('#nameInput').value = savedName;
else {
  fetch('/api/name').then((r) => r.json())
    .then(({ name }) => { if (!$('#nameInput').value) $('#nameInput').value = name; })
    .catch(() => { if (!$('#nameInput').value) $('#nameInput').value = 'p1'; });
}

const SENSOR_ERROR = {
  denied: 'sensors denied: allow motion & orientation and retry',
  insecure: 'sensors need https',
};

const net = createNet({
  onState: applyState,
  onConnection: (c) => { S.online = c; showConnection(); },
  // dopo una riconnessione l'host ci vede come giocatore nuovo: rimandiamo le parti accese
  onRejoin: resendAll,
});

let entering = false;
$('#btnEnter').addEventListener('click', async () => {
  if (entering) return;
  entering = true;
  try {
    // i sensori si chiedono qui: su iOS il permesso deve partire da questo tocco
    lobbyMsg('sensors...');
    const r = await sensors.enable();
    if (SENSOR_ERROR[r]) return lobbyMsg(SENSOR_ERROR[r]);
    // 'nodata': computer senza sensori, si punta con mouse e frecce (sim)
    S.sim = r !== 'ok';

    S.name = $('#nameInput').value.trim();
    lobbyMsg('joining...');
    const res = await net.join({ role: S.role, name: S.name, genre: S.genre, client: CLIENT_ID });
    if (!res.ok) return lobbyMsg(res.error || 'join failed');
    S.name = res.name || S.name;
    store.set('ss-name', AUTO_NAME.test(S.name) ? '' : S.name);
    lobbyMsg('');
    startPlay();
  } finally {
    entering = false;
  }
});

// ================= stato della stanza (key e bpm arrivano dall'host) =================
function applyState(s) {
  if (Number.isFinite(s.bpm)) S.bpm = s.bpm;
  if (typeof s.host === 'boolean') {
    // host appena (ri)aperto: non sa ancora nulla di noi
    if (s.host && !S.host && S.joined) resendAll();
    S.host = s.host;
  }
  if (s.scale) {
    const sc = validScale(s.scale);
    const changed = sc.tonic !== S.scale.tonic || sc.mode !== S.scale.mode;
    S.scale = sc;
    if (changed && S.joined) applyScale();
  }
  if (S.joined) display.setStatus({ bpm: S.bpm });
  showConnection();
}
/** Rimanda all'host lo stato completo (dopo una riconnessione o se l'host si è ricaricato). */
function resendAll() {
  S.last.aimKey = '';
  if (S.role === 'drums') sendDrums();
}
function showConnection() {
  if (S.joined) display.setStatus({ connected: S.online && S.host });
}

// ================= play =================
let display, pad;

async function keepAwake() {
  try { if ('wakeLock' in navigator) S.wake = await navigator.wakeLock.request('screen'); } catch { /* ignore */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.joined) keepAwake(); });

function startPlay() {
  $('#lobby').hidden = true;
  $('#play').hidden = false;
  keepAwake();

  display = createDisplay($('#lcd'));
  pad = createPad($('#pad'), {
    play: () => { S.holding = true; playAimed(); },
    stop: () => { S.holding = false; net.send(MSG.CHORD_OFF, {}); },
    fxStart: () => { S.fx.active = true; S.fxFrom = null; net.send(MSG.FX_START, {}); },
    fx: (x, y) => { S.fx.x = x; S.fx.y = y; S.fxDisp.x = x; S.fxDisp.y = y; },
    fxEnd: () => endFx(),
    drumToggle: () => toggleDrum(S.sector),
  });
  S.joined = true;
  setupRole();
  display.setStatus({ connected: S.online && S.host, bpm: S.bpm, sim: S.sim });
  display.setSector(S.sector);

  requestAnimationFrame(frame);
  setInterval(sendLoop, 1000 / SEND_HZ);
}

function setupRole() {
  const role = S.role;
  pad.setRole(role);
  document.body.dataset.role = role;
  $('#play').classList.toggle('melodic', melodic());
  if (!melodic()) tracker.setCount(SECTOR_COUNT);
  display.setMode(role === 'drums' ? 'drums' : 'chords', S.genre);
  applyScale();
  if (melodic()) setOctave(0);
  else display.setStatus({ octave: null });
  if (role === 'drums') { sendDrums(); updateDrums(); }
  S.fxDisp = { ...NEUTRAL_FX[role] };
  S.fxFrom = null;
}

/** La key è cambiata sull'host (o primo avvio): accordi o note dell'arco da rifare. */
function applyScale() {
  if (S.role === 'harmony') display.setChords(chordsFor(S.scale));
  if (melodic()) {
    tracker.setCount(scaleSteps(S.scale));
    S.sector = tracker.sector;
    display.setChords(scaleNotes(S.scale));
  }
  const tag = S.role === 'drums' ? `drums ${GENRES[S.genre].label}` : `${S.role} ${scaleLabel(S.scale)}`;
  display.setStatus({ role: S.role, tag });
}

/** Suona ciò che si punta: accordo (harmony) o nota (bass, lead). */
function playAimed() {
  if (S.role === 'harmony') net.send(MSG.CHORD_ON, { index: S.sector });
  else if (melodic()) net.send(MSG.BASS_NOTE, { index: S.sector, octave: S.octave });
}

function endFx() {
  if (!S.fx.active) return;
  S.fx.active = false;
  S.fxFrom = { ...S.fxDisp, t: performance.now() };
  net.send(MSG.FX_END, {});
}

// ---- drums: la bussola sceglie la parte, il tap accende/spegne il suo pattern ----
function sendDrums() { net.send(MSG.DRUM_SET, { parts: [...S.drums] }); }
function updateDrums() {
  display.setActive(S.drums);
  pad.setDrumMessage(DRUM_PARTS[S.sector]?.name || '', S.drums.has(S.sector));
}
function toggleDrum(i) {
  if (!DRUM_PARTS[i]) return;
  if (S.drums.has(i)) S.drums.delete(i); else S.drums.add(i);
  navigator.vibrate?.(S.drums.has(i) ? [12, 40, 12] : 20);
  sendDrums();
  updateDrums();
}

// ---- tasti ----
function calibrate() {
  const h = currentHeading();
  if (h !== null) S.center = h;
  navigator.vibrate?.(15);
}
$('#btnCal').addEventListener('click', calibrate);

function setOctave(o) {
  const [lo, hi] = OCTAVE_RANGE[S.role];
  S.octave = clamp(o, lo, hi);
  $('#btnOctDown').disabled = S.octave <= lo;
  $('#btnOctUp').disabled = S.octave >= hi;
  display.setStatus({ octave: S.octave });
  if (S.holding) playAimed();
}
$('#btnOctDown').addEventListener('click', () => setOctave(S.octave - 1));
$('#btnOctUp').addEventListener('click', () => setOctave(S.octave + 1));
document.addEventListener('click', (e) => e.target.closest?.('.btn, .role') && e.target.blur?.());

// ---- fallback desktop ----
const compassModule = $('#compassModule');
compassModule.addEventListener('pointermove', (e) => {
  if (!S.sim || e.pointerType === 'touch') return;
  const r = compassModule.getBoundingClientRect();
  S.simHeading = wrap360(((e.clientX - r.left) / r.width - 0.5) * 180);
});
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); S.simShake = true; }
  else if (S.sim && e.code === 'ArrowLeft') { e.preventDefault(); S.simHeading = wrap360(S.simHeading - 4); }
  else if (S.sim && e.code === 'ArrowRight') { e.preventDefault(); S.simHeading = wrap360(S.simHeading + 4); }
});
window.addEventListener('keyup', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); S.simShake = false; }
});

// ---- loop ----
function currentHeading() { return ema.value; }

let tPrev = performance.now();
function frame(t) {
  const dt = Math.min(0.1, (t - tPrev) / 1000);
  tPrev = t;

  // heading: sensore o simulato, poi smoothing circolare
  const raw = S.sim ? S.simHeading : sensors.state.heading;
  if (raw !== null && raw !== undefined) ema.update(raw, dt);
  const h = ema.value;
  if (h !== null) {
    if (S.center === null) S.center = h; // auto-calibrazione iniziale
    S.angle = relativeAngle(h, S.center);
    const prev = tracker.sector;
    S.sector = tracker.update(S.angle);
    if (S.sector !== prev) {
      navigator.vibrate?.(8);
      if (S.role === 'drums') updateDrums();
      // bass e lead: col dito giù, puntare un'altra nota la suona legata
      if (melodic() && S.holding) playAimed();
    }
  }
  display.setAngle(S.angle);
  display.setSector(S.sector);
  display.frame();

  // shake: passa-alto già nel sensore; qui inviluppo (attacco veloce, rilascio ~400 ms)
  let x = 0;
  if (S.sim) x = S.simShake ? 0.55 + 0.45 * Math.sin(t / 35) ** 2 : 0;
  else if (t - sensors.state.shakeAt < 200) x = sensors.state.shakeRaw;
  S.shakeEnv = x > S.shakeEnv ? S.shakeEnv + (x - S.shakeEnv) * 0.7 : S.shakeEnv * Math.exp(-dt / 0.4);
  if (S.shakeEnv < 0.003) S.shakeEnv = 0;
  S.shake = clamp01(S.shakeEnv);

  // meter fx: ritorno al neutro in ~600 ms dopo il rilascio
  if (!S.fx.active && S.fxFrom) {
    const k = Math.min(1, (t - S.fxFrom.t) / (FX_RESET_S * 1000));
    const n = NEUTRAL_FX[S.role];
    S.fxDisp.x = S.fxFrom.x + (n.x - S.fxFrom.x) * k;
    S.fxDisp.y = S.fxFrom.y + (n.y - S.fxFrom.y) * k;
    if (k >= 1) S.fxFrom = null;
  }
  display.setMeters({ filter: S.fxDisp.x, reverb: S.fxDisp.y, vib: S.shake });
  display.setStatus({ sim: S.sim });
  requestAnimationFrame(frame);
}

// continui limitati a 30 invii/s
function sendLoop() {
  // direzione, settore puntato e ottava vanno all'host per tutti i ruoli: l'host ridisegna lo stesso display
  const aimKey = `${S.sector}|${S.octave}`;
  if (Math.abs(S.angle - S.last.aim) > 0.4 || aimKey !== S.last.aimKey) {
    S.last.aim = S.angle;
    S.last.aimKey = aimKey;
    net.send(MSG.AIM, { angle: Math.round(S.angle * 10) / 10, sector: S.sector, octave: S.octave });
  }
  const sh = Math.round(S.shake * 100) / 100;
  if (sh !== S.last.shake) { S.last.shake = sh; net.send(MSG.SHAKE, { intensity: sh }); }
  if (S.fx.active) {
    const key = `${S.fx.x.toFixed(3)},${S.fx.y.toFixed(3)}`;
    if (key !== S.last.fx) { S.last.fx = key; net.send(MSG.FX, { x: S.fx.x, y: S.fx.y }); }
  }
}
