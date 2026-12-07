// Display della bussola: arco a settori, ago, nome di ciò che si punta e meter (filter, reverb, vibrato).
// L'arco ha tanti settori quanti gli elementi: 7 accordi (harmony), 7 parti (drums), le note della scala (bass, lead).
// Lo usano il controller (un ago, il proprio) e l'host (un pannello per strumento, un ago per giocatore).
// Il colore è quello dello strumento (--c, da data-role sulla radice).
import './display.css';
import { SECTOR_COUNT, chordsFor } from './chords.js';
import { DRUM_PARTS, GENRES, STEPS, validGenre } from './drums.js';
import { polar, sectorPath, svgEl } from './arc.js';

const CX = 100, CY = 98, R0 = 60, R1 = 82, RL = 94;
const GAP = 1.1; // gradi di spazio tra due settori
const NEEDLE_IN = 50, NEEDLE_OUT = 85; // l'ago copre solo l'anello: il centro resta libero per il nome
const ME = 'me';

export function createDisplay(root) {
  root.classList.add('dsp');
  root.innerHTML = `
    <div class="dsp-top">
      <span class="dot st-dot"></span>
      <span class="st-role">harmony</span><span class="st-tag"></span>
      <span class="st-oct chip" hidden></span>
      <span class="sp"></span>
      <span class="st-sim chip warn" hidden>sim</span><span class="st-right"></span>
    </div>
    <svg class="arc" viewBox="0 -6 200 110" preserveAspectRatio="xMidYMid meet"></svg>
    <div class="dsp-foot">
      <div class="fx-row">
        <div class="m" data-m="filter"><span>filter</span><div class="bar"><i></i></div></div>
        <div class="m" data-m="reverb"><span>reverb</span><div class="bar"><i></i></div></div>
        <div class="m" data-m="vib"><span>vibrato</span><div class="bar"><i></i></div></div>
      </div>
      <div class="steps-row"></div>
    </div>`;
  const $ = (sel) => root.querySelector(sel);

  const bars = {};
  root.querySelectorAll('.m').forEach((m) => { bars[m.dataset.m] = m.querySelector('i'); });
  const lastM = { filter: -1, reverb: -1, vib: -1 };

  const stepsRow = $('.steps-row');
  const steps = [];
  // 16 step in gruppi da 4 (un quarto per gruppo)
  let grp = null;
  for (let i = 0; i < STEPS; i++) {
    if (i % 4 === 0) grp = stepsRow.appendChild(document.createElement('div'));
    steps.push(grp.appendChild(document.createElement('i')));
  }

  const svg = $('.arc');
  svgEl('line', { class: 'base', x1: CX - R1 - 6, y1: CY, x2: CX + R1 + 6, y2: CY }, svg);
  const arcG = svgEl('g', {}, svg);
  let sectors = [], labels = [];
  let count = 0;

  /** Ridisegna l'arco con n settori (solo se cambia il numero). */
  function buildArc(n) {
    if (n === count) return;
    count = n;
    arcG.replaceChildren();
    sectors = []; labels = [];
    const deg = 180 / n;
    for (let i = 0; i < n; i++) {
      const a0 = i * deg + (i ? GAP / 2 : 0), a1 = (i + 1) * deg - (i < n - 1 ? GAP / 2 : 0);
      sectors.push(svgEl('path', { class: 'sector', d: sectorPath(CX, CY, R0, R1, a0, a1) }, arcG));
    }
    for (let i = 0; i < n; i++) {
      const [x, y] = polar(CX, CY, RL, (i + 0.5) * deg);
      labels.push(svgEl('text', { class: 'lab', x: x.toFixed(2), y: (y + 3).toFixed(2), 'text-anchor': 'middle', 'font-size': 9 }, arcG));
    }
  }
  buildArc(SECTOR_COUNT);

  // nome (grande) e grado, al centro dell'arco
  const nameT = svgEl('text', { class: 'name', x: 100, y: 90, 'text-anchor': 'middle', 'font-size': 30 }, svg);
  const degT = svgEl('text', { class: 'deg', x: 118, y: 90, 'text-anchor': 'start', 'font-size': 10 }, svg);

  // aghi: uno solo sul controller, uno per giocatore sull'host
  const needleLayer = svgEl('g', {}, svg);
  const needles = new Map(); // id -> { g, lab, target, shown }

  function addNeedle(id, color = '', label = '') {
    const g = svgEl('g', {}, needleLayer);
    // bordo scuro sotto: l'ago si vede anche sul settore pieno dello stesso colore
    svgEl('line', { class: 'tip-edge', x1: CX, y1: CY - NEEDLE_IN, x2: CX, y2: CY - NEEDLE_OUT }, g);
    const tip = svgEl('line', { class: 'tip', x1: CX, y1: CY - NEEDLE_IN, x2: CX, y2: CY - NEEDLE_OUT }, g);
    tip.style.stroke = color || 'var(--c)';
    const lab = label ? svgEl('text', { class: 'pname', 'text-anchor': 'middle', 'font-size': 7 }, needleLayer) : null;
    if (lab) lab.textContent = label;
    const n = { g, lab, target: 90, shown: 90 };
    needles.set(id, n);
    return n;
  }
  function removeNeedle(id) {
    const n = needles.get(id);
    if (!n) return;
    n.g.remove(); n.lab?.remove();
    needles.delete(id);
  }

  let sector = -1;
  let playing = new Set(); // settori che stanno suonando (host)
  let mode = 'chords', genre = null, active = new Set();
  let chords = chordsFor(null);

  // nome e grado affiancati e centrati insieme (larghezze misurate, stimate se il display è nascosto)
  function placeName(name, deg, fs) {
    nameT.textContent = name;
    degT.textContent = deg;
    nameT.setAttribute('font-size', fs);
    const wn = nameT.getComputedTextLength() || name.length * fs * 0.55;
    const wd = degT.getComputedTextLength() || deg.length * 10 * 0.6;
    const x0 = 100 - (wn + 4 + wd) / 2;
    nameT.setAttribute('x', (x0 + wn / 2).toFixed(1));
    degT.setAttribute('x', (x0 + wn + 4).toFixed(1));
  }

  // chords: il settore puntato è evidenziato, quello che suona è pieno.
  // drums: evidenziati i settori accesi, contorno su quello puntato.
  function render() {
    const i = sector;
    const drums = mode === 'drums';
    sectors.forEach((s, k) => {
      s.classList.toggle('on', k === i);
      s.classList.toggle('act', drums && active.has(k));
      s.classList.toggle('play', !drums && playing.has(k));
    });
    labels.forEach((l, k) => l.classList.toggle('on', k === i));
    if (i < 0 || i >= count) {
      nameT.textContent = ''; degT.textContent = '';
      steps.forEach((r) => r.removeAttribute('class'));
      return;
    }
    if (drums) {
      const part = DRUM_PARTS[i];
      const on = active.has(i);
      placeName(part?.name || '', on ? 'on' : 'off', 24);
      degT.classList.toggle('lit', on);
      const pat = (part && GENRES[genre].patterns[part.key]) || '';
      steps.forEach((r, k) => r.setAttribute('class', pat[k] === 'X' ? 'acc' : pat[k] && pat[k] !== '.' ? 'hit' : ''));
      stepsRow.classList.toggle('live', on);
    } else {
      const { display, degree } = chords[i];
      degT.classList.remove('lit');
      placeName(display, degree, display.length <= 2 ? 34 : display.length <= 4 ? 27 : 22);
    }
  }

  function setSector(i) {
    if (i === sector) return;
    sector = i;
    render();
  }

  function setMode(m, g) {
    mode = m;
    genre = validGenre(g);
    const drums = m === 'drums';
    root.classList.toggle('drums', drums);
    buildArc(drums ? SECTOR_COUNT : chords.length);
    for (let k = 0; k < count; k++) labels[k].textContent = drums ? DRUM_PARTS[k]?.short || '' : chords[k].display;
    render();
  }

  function setMeter(name, v) {
    const q = Math.round(Math.min(1, Math.max(0, v)) * 100);
    if (q === lastM[name]) return;
    lastM[name] = q;
    bars[name].style.transform = `scaleX(${q / 100})`;
  }

  return {
    /** direzione 0-180 dell'ago `id` (sul controller c'è solo il proprio) */
    setAngle(a, id = ME) { (needles.get(id) || addNeedle(id)).target = a; },
    /** host: un ago per giocatore, [{ id, color, label }] */
    setNeedles(list) {
      const ids = new Set(list.map((p) => p.id));
      for (const id of [...needles.keys()]) if (!ids.has(id)) removeNeedle(id);
      for (const p of list) {
        const n = needles.get(p.id);
        // colore o nome cambiati: si rifà l'ago
        if (n && (n.color !== p.color || (n.lab?.textContent || '') !== p.label)) removeNeedle(p.id);
        if (!needles.has(p.id)) Object.assign(addNeedle(p.id, p.color, p.label), { color: p.color, target: n?.target ?? 90, shown: n?.shown ?? 90 });
      }
    },
    setSector,
    setMode,
    /** host: settori che stanno suonando */
    setPlaying(list) { playing = new Set(list); render(); },
    setActive(set) { active = new Set(set); render(); },
    /** elementi dell'arco: accordi (harmony) o note della scala (bass, lead), { display, degree } */
    setChords(list) { chords = list; setMode(mode, genre); },
    setMeters({ filter, reverb, vib }) { setMeter('filter', filter); setMeter('reverb', reverb); setMeter('vib', vib); },
    setStatus({ connected, role, tag, bpm, right, sim, octave }) {
      if (connected !== undefined) $('.st-dot').classList.toggle('on', connected);
      if (octave !== undefined) {
        $('.st-oct').hidden = octave === null;
        $('.st-oct').textContent = `oct ${octave > 0 ? '+' : ''}${octave}`;
      }
      if (role !== undefined) {
        root.dataset.role = role;
        $('.st-role').textContent = role;
      }
      if (tag !== undefined || role !== undefined) {
        const r = root.dataset.role || '';
        $('.st-tag').textContent = (tag || '').replace(new RegExp(`^${r}\\s*`), '');
      }
      if (bpm !== undefined) $('.st-right').textContent = `${Math.round(bpm)} bpm`;
      if (right !== undefined) $('.st-right').textContent = right;
      if (sim !== undefined) $('.st-sim').hidden = !sim;
    },
    /** da chiamare a ogni frame: movimento fluido degli aghi */
    frame() {
      for (const n of needles.values()) {
        n.shown += (n.target - n.shown) * 0.4;
        n.g.setAttribute('transform', `rotate(${(n.shown - 90).toFixed(2)} ${CX} ${CY})`);
        if (n.lab) {
          const [x, y] = polar(CX, CY, 71, n.shown);
          n.lab.setAttribute('x', x.toFixed(1));
          n.lab.setAttribute('y', (y + 2.5).toFixed(1));
        }
      }
    },
  };
}
