import '../shared/theme.css';
import './style.css';
import { io } from 'socket.io-client';
import QRCode from 'qrcode';
import { MSG } from '../shared/messages.js';
import { DRUM_PARTS, GENRES } from '../shared/drums.js';
import { KEY_MODES, MODES, TONICS, prettyNote, validScale } from '../shared/keys.js';
import { MIN_BPM, MAX_BPM, DEFAULT_BPM } from '../shared/constants.js';
import { Engine } from './audio/engine.js';
import { createPanels } from './panels.js';

const $ = (s) => document.querySelector(s);
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

const panels = createPanels($('#panels'));

let players = [];
let colors = new Map();

const engine = new Engine({
  onBeat: (beat) => {
    // quattro led, uno per quarto: si accende quello del quarto corrente
    document.querySelectorAll('#beats i').forEach((el, i) => el.classList.toggle('on', i === beat % 4));
  },
});

const socket = io({ transports: ['websocket', 'polling'] });

// key e bpm della stanza: li decide l'host e li manda a tutti i controller
let scale = validScale(null);
function pushState() {
  if (socket.connected) socket.emit(MSG.HOST_STATE, { bpm: engine.bpm, running: engine.running, scale });
}

function setScale(s) {
  scale = validScale(s);
  if (!KEY_MODES.includes(scale.mode)) scale.mode = KEY_MODES[0];
  store.set('ss-scale', JSON.stringify(scale));
  $('#keyNote').textContent = prettyNote(scale.tonic);
  $('#keyMode').textContent = MODES[scale.mode].label;
  panels.setScale(scale);
  engine.setScale(scale);
  pushState();
}
const stepTonic = (d) => setScale({ ...scale, tonic: TONICS[(TONICS.indexOf(scale.tonic) + d + 12) % 12] });
$('#keyDown').addEventListener('click', () => stepTonic(-1));
$('#keyUp').addEventListener('click', () => stepTonic(1));
$('#keyMode').addEventListener('click', () => {
  setScale({ ...scale, mode: KEY_MODES[(KEY_MODES.indexOf(scale.mode) + 1) % KEY_MODES.length] });
});
try { setScale(JSON.parse(store.get('ss-scale'))); } catch { setScale(null); }

function setBpm(b) {
  $('#bpm').textContent = engine.setBpm(Math.min(MAX_BPM, Math.max(MIN_BPM, b)));
  store.set('ss-bpm', engine.bpm);
  pushState();
}
$('#bpmDown').addEventListener('click', () => setBpm(engine.bpm - 1));
$('#bpmUp').addEventListener('click', () => setBpm(engine.bpm + 1));
window.addEventListener('keydown', (e) => {
  if (e.key === '+' || e.key === '=') setBpm(engine.bpm + 1);
  if (e.key === '-') setBpm(engine.bpm - 1);
});
setBpm(Number(store.get('ss-bpm')) || DEFAULT_BPM);

// Niente tasto start: la stanza è sempre attiva. I browser però sbloccano l'audio solo dopo
// un gesto, quindi il primo clic o tasto sulla pagina avvia audio e sequencer.
let audio = null;
function startAudio() {
  audio ??= engine.start().then(() => {
    if (!engine.running) engine.toggleTransport();
    document.body.classList.add('audio-on');
    for (const ev of ['pointerdown', 'click', 'keydown']) window.removeEventListener(ev, startAudio, true);
    pushState();
  });
}
for (const ev of ['pointerdown', 'click', 'keydown']) window.addEventListener(ev, startAudio, true);

async function renderQr() {
  let host = location.hostname;
  if (['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) {
    try {
      const { ips } = await (await fetch('/api/info')).json();
      if (ips[0]) host = ips[0];
    } catch { /* ignore */ }
  }
  const url = `https://${host}${location.port ? `:${location.port}` : ''}/controller/`;
  QRCode.toCanvas($('#qr'), url, { margin: 0, width: 240, color: { dark: '#0A0B0D', light: '#FFFFFF' } });
  $('#joinUrl').textContent = url.replace(/^https:\/\//, '');
}
renderQr();

function renderPlayers() {
  const el = $('#players');
  $('#playerCount').textContent = `${players.length}`;
  if (!players.length) { el.innerHTML = '<div class="empty">nobody yet: scan the code below to join</div>'; return; }
  el.innerHTML = players.map((p) => `
    <div class="row" data-role="${p.role}"><span class="chip-c" style="background:${colors.get(p.id) || 'var(--c)'}"></span>
    <span class="nm">${esc(p.name)}</span><span class="rl">${roleTag(p)}</span>
    ${p.role === 'drums' ? drumRow(p.id) : ''}</div>`).join('');
}
const roleTag = (p) => (p.role === 'drums' ? `drums ${GENRES[p.genre]?.label || ''}` : p.role);
function drumRow(id) {
  const on = engine.drumState.get(id) || new Set();
  return `<div class="drow">${DRUM_PARTS.map((d, i) => `<span class="${on.has(i) ? 'on' : ''}">${d.short}</span>`).join('')}</div>`;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

socket.on('connect', () => {
  socket.emit(MSG.HOST_CREATE, {}, (res) => {
    if (!res?.ok) return;
    applyPlayers(res.players);
    pushState();
  });
});

function applyPlayers(list) {
  players = list;
  colors = panels.setPlayers(list);
  engine.sync(list);
  renderPlayers();
}
socket.on(MSG.PLAYERS, applyPlayers);
// un'altra pagina host si è chiusa e questa torna attiva: rimandiamo key e bpm
socket.on(MSG.HOST_ACTIVE, pushState);

// i pannelli seguono i controller anche prima che l'audio sia sbloccato
const SHOW = {
  [MSG.AIM]: (m) => panels.aim(m.id, m),
  [MSG.CHORD_ON]: (m) => panels.play(m.id, m.index),
  [MSG.BASS_NOTE]: (m) => panels.play(m.id, m.index),
  [MSG.CHORD_OFF]: (m) => panels.play(m.id, null),
  [MSG.FX]: (m) => panels.fx(m.id, m.x, m.y),
  [MSG.FX_END]: (m) => panels.fxEnd(m.id),
  [MSG.SHAKE]: (m) => panels.shake(m.id, m.intensity),
  [MSG.DRUM_SET]: (m) => { panels.drums(m.id, m.parts || []); },
};
for (const ev of [MSG.AIM, MSG.CHORD_ON, MSG.CHORD_OFF, MSG.FX_START, MSG.FX, MSG.FX_END, MSG.SHAKE, MSG.BASS_NOTE, MSG.DRUM_SET]) {
  socket.on(ev, (m) => {
    SHOW[ev]?.(m);
    if (ev !== MSG.AIM) engine.handle(ev, m);
    if (ev === MSG.DRUM_SET) renderPlayers();
  });
}

renderPlayers();
(function loop(t) { panels.frame(t); requestAnimationFrame(loop); })();
