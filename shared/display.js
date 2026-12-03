// Display LCD della bussola: arco VU meter, ago, meter (flt, rev, vib) e nome di ciò che si punta.
// L'arco ha tanti settori quanti gli elementi: 7 accordi (harmony), 7 parti (drums), le note della scala (bass, lead).
// Lo usano il controller (un ago, il proprio) e l'host (un pannello per strumento, un ago per giocatore).
import './display.css';
import { SECTOR_COUNT, chordsFor } from './chords.js';
import { DRUM_PARTS, GENRES, STEPS, validGenre } from './drums.js';
import { polar, sectorPath, svgEl } from './arc.js';

const CX = 100, CY = 100, R0 = 58, R1 = 80, RL = 90;
const ME = 'me';

export function createDisplay(root) {
  root.innerHTML = `
    <div class="lcd-grid">
      <div class="status">
        <span class="dot st-dot"></span>
        <span class="st-role">harmony</span><span class="st-oct" hidden></span><span class="sp"></span>
        <span class="st-sim sim" hidden>sim</span><span class="st-right"></span>
      </div>
      <div class="lcd-main">
        <div class="meters">
          <div class="meter-col"><div class="meter" data-m="filter"></div><span>flt</span></div>
          <div class="meter-col"><div class="meter" data-m="reverb"></div><span>rev</span></div>
        </div>
        <svg class="arc" viewBox="0 0 200 112" preserveAspectRatio="xMidYMax meet"></svg>
        <div class="meters">
          <div class="meter-col"><div class="meter" data-m="vib"></div><span>vib</span></div>
        </div>
      </div>
    </div>`;
  const $ = (sel) => root.querySelector(sel);

  const SEG = 12;
  const meters = {};
  root.querySelectorAll('.meter').forEach((m) => {
    for (let i = 0; i < SEG; i++) m.appendChild(document.createElement('i'));
    meters[m.dataset.m] = [...m.children];
  });
  const lastLit = { filter: -1, reverb: -1, vib: -1 };

  const svg = $('.arc');
  const arcG = svgEl('g', {}, svg);
  let sectors = [], labels = [], labBg = [], labX = [];
  let count = 0;

  /** Ridisegna l'arco con n settori (solo se cambia il numero). */
  function buildArc(n) {
    if (n === count) return;
    count = n;
    arcG.replaceChildren();
    sectors = []; labels = []; labBg = []; labX = [];
    const deg = 180 / n;
    for (let i = 0; i < n; i++) {
      sectors.push(svgEl('path', { class: 'sector', d: sectorPath(CX, CY, R0, R1, i * deg, (i + 1) * deg) }, arcG));
    }
    // tacche: confini dei settori e tacche minori
    for (let i = 0; i <= n; i++) {
      const [x0, y0] = polar(CX, CY, R1, i * deg), [x1, y1] = polar(CX, CY, R1 + 4, i * deg);
      svgEl('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: '#1E2427', 'stroke-width': 0.8 }, arcG);
    }
    for (let i = 0; i < n; i++) for (let k = 1; k < 4; k++) {
      const a = i * deg + (k * deg) / 4;
      const [x0, y0] = polar(CX, CY, R1, a), [x1, y1] = polar(CX, CY, R1 + 2, a);
      svgEl('line', { x1: x0, y1: y0, x2: x1, y2: y1, stroke: '#1E2427', 'stroke-width': 0.5 }, arcG);
    }
    for (let i = 0; i < n; i++) {
      const [x, y] = polar(CX, CY, RL + 2, (i + 0.5) * deg);
      labBg.push(svgEl('rect', { class: 'lab-bg', x: x - 9, y: y - 6, width: 18, height: 9 }, arcG));
      labels.push(svgEl('text', { class: 'lab', x, y: y + 2, 'text-anchor': 'middle', 'font-size': 10 }, arcG));
      labX.push(x);
    }
  }
  buildArc(SECTOR_COUNT);

  // testo dell'etichetta + sfondo largo quanto serve (es. "B♭m7")
  function setLabel(k, text) {
    labels[k].textContent = text;
    const w = Math.max(18, text.length * 5 + 4);
    labBg[k].setAttribute('x', (labX[k] - w / 2).toFixed(2));
    labBg[k].setAttribute('width', w);
  }
  // nome (grande) e grado
  const nameT = svgEl('text', { x: 92, y: 92, 'text-anchor': 'middle', 'font-size': 30 }, svg);
  const degT = svgEl('text', { x: 118, y: 92, 'text-anchor': 'start', 'font-size': 11 }, svg);
  // drums: i 16 step del pattern puntato, in gruppi da 4
  const stepsG = svgEl('g', { class: 'steps' }, svg);
  const steps = [];
  for (let i = 0; i < STEPS; i++) {
    const x = 64 + i * 4.2 + Math.floor(i / 4) * 1.6;
    steps.push(svgEl('rect', { x: x.toFixed(2), y: 55, width: 3.2, height: 4 }, stepsG));
  }

  // aghi: uno solo sul controller, uno per giocatore sull'host
  const needleLayer = svgEl('g', {}, svg);
  svgEl('circle', { cx: CX, cy: CY, r: 4, fill: '#FF5B1A' }, svg);
  svgEl('circle', { cx: CX, cy: CY, r: 1.3, fill: '#C8D3D6' }, svg);
  const needles = new Map(); // id -> { g, label, target, shown }

  function addNeedle(id, color = '#FF5B1A', label = '') {
    const g = svgEl('g', {}, needleLayer);
    // bordo scuro sotto il colore: si vede anche l'ago chiaro sull'LCD
    if (color !== '#FF5B1A') svgEl('line', { x1: CX, y1: CY, x2: CX, y2: CY - 78, stroke: '#1E2427', 'stroke-width': 3.2 }, g);
    svgEl('line', { x1: CX, y1: CY, x2: CX, y2: CY - 77, stroke: color, 'stroke-width': 1.8 }, g);
    const lab = label ? svgEl('text', { class: 'pname', 'text-anchor': 'middle', 'font-size': 8 }, needleLayer) : null;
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

  // chords: il settore puntato è pieno, quello che suona è arancione.
  // drums: pieni i settori accesi, etichetta invertita su quello puntato.
  function render() {
    const i = sector;
    const drums = mode === 'drums';
    sectors.forEach((s, k) => {
      s.classList.toggle('on', i >= 0 && (drums ? active.has(k) : k === i));
      s.classList.toggle('play', !drums && playing.has(k));
    });
    labels.forEach((l, k) => l.classList.toggle('on', k === i));
    labBg.forEach((l, k) => l.classList.toggle('on', k === i));
    if (i < 0 || i >= count) { nameT.textContent = ''; degT.textContent = ''; return; }
    if (drums) {
      const part = DRUM_PARTS[i];
      nameT.textContent = part?.name || '';
      degT.textContent = active.has(i) ? 'on' : 'off';
      const pat = (part && GENRES[genre].patterns[part.key]) || '';
      steps.forEach((r, k) => r.setAttribute('class', pat[k] && pat[k] !== '.' ? 'hit' : ''));
    } else {
      const { display, degree } = chords[i];
      nameT.textContent = display;
      degT.textContent = degree;
      const fs = display.length <= 2 ? 30 : display.length <= 4 ? 24 : 19;
      nameT.setAttribute('font-size', fs);
      // nome e grado affiancati e centrati insieme (larghezze misurate, stimate se il display è nascosto)
      const wn = nameT.getComputedTextLength() || display.length * fs * 0.42;
      const wd = degT.getComputedTextLength() || degree.length * 11 * 0.42;
      const x0 = 100 - (wn + 3 + wd) / 2;
      nameT.setAttribute('x', (x0 + wn / 2).toFixed(1));
      degT.setAttribute('x', (x0 + wn + 3).toFixed(1));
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
    buildArc(drums ? SECTOR_COUNT : chords.length);
    for (let k = 0; k < count; k++) setLabel(k, drums ? DRUM_PARTS[k]?.short || '' : chords[k].display);
    stepsG.style.display = drums ? '' : 'none';
    nameT.setAttribute('font-size', drums ? 22 : 30);
    nameT.setAttribute('x', drums ? 100 : 92);
    nameT.setAttribute('y', drums ? 80 : 92);
    degT.setAttribute('x', drums ? 100 : 118);
    degT.setAttribute('text-anchor', drums ? 'middle' : 'start');
    render();
  }

  function setMeter(name, v) {
    const lit = Math.round(Math.min(1, Math.max(0, v)) * SEG);
    if (lit === lastLit[name]) return;
    lastLit[name] = lit;
    meters[name].forEach((el, i) => el.classList.toggle('on', i < lit));
  }

  return {
    /** direzione 0-180 dell'ago `id` (sul controller c'è solo il proprio) */
    setAngle(a, id = ME) { (needles.get(id) || addNeedle(id)).target = a; },
    /** host: un ago per giocatore, [{ id, color, label }] */
    setNeedles(list) {
      const ids = new Set(list.map((p) => p.id));
      for (const id of [...needles.keys()]) if (!ids.has(id)) removeNeedle(id);
      for (const p of list) if (!needles.has(p.id)) addNeedle(p.id, p.color, p.label);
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
        $('.st-role').textContent = tag || role;
        // lo scuotimento (vibrato) agisce solo su harmony; filtro e riverbero non esistono nelle drums
        $('[data-m="vib"]').closest('.meters').style.visibility = role === 'harmony' ? '' : 'hidden';
        $('[data-m="filter"]').closest('.meters').style.visibility = role === 'drums' ? 'hidden' : '';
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
          const [x, y] = polar(CX, CY, 70, n.shown);
          n.lab.setAttribute('x', x.toFixed(1));
          n.lab.setAttribute('y', (y + 3).toFixed(1));
        }
      }
    },
  };
}
