// Host: quattro pannelli, uno per strumento, con lo stesso display del controller.
// Ogni pannello ha un ago per ogni giocatore di quello strumento; arco, nome, meter e pattern
// seguono l'ultimo giocatore che si è mosso o ha suonato (di solito ce n'è uno solo).
import { createDisplay } from '../shared/display.js';
import { ROLES, NEUTRAL_FX, FX_RESET_S, PLAYER_COLORS } from '../shared/constants.js';
import { chordsFor, melodicNotes } from '../shared/chords.js';
import { MELODIC_ROLES, scaleLabel, validScale } from '../shared/keys.js';

export function createPanels(container) {
  const panels = new Map(); // role -> { el, d, focus }
  const players = new Map(); // id -> stato del giocatore
  const usedSlots = new Set();
  let scale = validScale(null);
  let chord = null; // accordo seguito da bass e arp

  for (const role of ROLES) {
    const el = document.createElement('div');
    el.className = 'bezel panel-bezel empty';
    el.innerHTML = '<div class="lcd panel-lcd"></div>';
    container.appendChild(el);
    const d = createDisplay(el.firstChild);
    d.setMode(role === 'drums' ? 'drums' : 'chords');
    d.setSector(-1);
    panels.set(role, { role, el, d, focus: null });
  }

  const tag = (role) => (role === 'drums' ? 'drums' : `${role} ${scaleLabel(scale)}`);

  function setScale(s) {
    scale = validScale(s);
    for (const [role, p] of panels) {
      if (role === 'harmony') p.d.setChords(chordsFor(scale));
      if (MELODIC_ROLES.includes(role)) p.d.setChords(melodicNotes(scale, chord, role));
      refreshPanel(p);
    }
  }

  /** Nuovo accordo di harmony: cambiano le note sull'arco del basso. */
  function setChord(c) {
    chord = Number.isInteger(c) ? c : null;
    for (const role of MELODIC_ROLES) panels.get(role).d.setChords(melodicNotes(scale, chord, role));
  }

  /** Lista dei giocatori dal server. Ritorna id -> colore (per la lista players). */
  function setPlayers(list) {
    const ids = new Set(list.map((p) => p.id));
    for (const [id, p] of players) if (!ids.has(id)) { usedSlots.delete(p.slot); players.delete(id); }
    for (const info of list) {
      let p = players.get(info.id);
      if (!p || p.role !== info.role) {
        if (p) usedSlots.delete(p.slot);
        let slot = 0;
        while (usedSlots.has(slot)) slot++;
        usedSlots.add(slot);
        p = {
          id: info.id, slot, color: PLAYER_COLORS[slot % PLAYER_COLORS.length],
          angle: 90, sector: -1, octave: 0, playing: null, drums: new Set(),
          fx: { ...NEUTRAL_FX[info.role] }, fxFrom: null, fxActive: false, shake: 0,
        };
        players.set(info.id, p);
      }
      Object.assign(p, { name: info.name, role: info.role });
    }
    for (const panel of panels.values()) {
      const mine = list.filter((q) => q.role === panel.role).map((q) => players.get(q.id));
      panel.d.setNeedles(mine.map((q) => ({ id: q.id, color: q.color, label: mine.length > 1 ? q.name : '' })));
      if (!mine.some((q) => q.id === panel.focus)) panel.focus = mine[0]?.id ?? null;
      panel.el.classList.toggle('empty', !mine.length);
      panel.d.setStatus({ connected: mine.length > 0, right: mine.length ? mine.map((q) => q.name).join(' ') : 'no player' });
      refreshPanel(panel);
    }
    return new Map([...players].map(([id, p]) => [id, p.color]));
  }

  /** Il giocatore `id` diventa quello seguito dal suo pannello. */
  function touch(id) {
    const p = players.get(id);
    if (!p) return null;
    const panel = panels.get(p.role);
    if (panel.focus !== id) { panel.focus = id; refreshPanel(panel); }
    return p;
  }

  function refreshPanel(panel) {
    const p = players.get(panel.focus);
    const role = panel.role;
    if (role === 'drums') {
      panel.d.setMode('drums');
      panel.d.setActive(p?.drums || []);
    }
    panel.d.setStatus({ role, tag: tag(role), octave: MELODIC_ROLES.includes(role) && p ? p.octave : null });
    panel.d.setSector(p ? p.sector : -1);
    refreshPlaying(panel);
  }

  function refreshPlaying(panel) {
    const on = [...players.values()].filter((q) => q.role === panel.role && q.playing !== null).map((q) => q.playing);
    panel.d.setPlaying(on);
  }

  return {
    setScale,
    setChord,
    setPlayers,
    aim(id, { angle, sector, octave }) {
      const p = touch(id);
      if (!p) return;
      if (Number.isFinite(angle)) p.angle = angle;
      if (Number.isInteger(sector)) p.sector = sector;
      if (Number.isInteger(octave)) p.octave = octave;
      const panel = panels.get(p.role);
      panel.d.setAngle(p.angle, id);
      if (panel.focus === id) {
        panel.d.setSector(p.sector);
        if (MELODIC_ROLES.includes(p.role)) panel.d.setStatus({ octave: p.octave });
      }
    },
    /** harmony: accordo; bass: nota; arp: pattern. null = rilascio */
    play(id, index) {
      const p = touch(id);
      if (!p || p.role === 'drums') return;
      p.playing = Number.isInteger(index) ? index : null;
      refreshPlaying(panels.get(p.role));
    },
    fx(id, x, y) {
      const p = touch(id);
      if (!p || x === undefined) return;
      p.fxActive = true; p.fxFrom = null; p.fx = { x, y };
    },
    fxEnd(id) {
      const p = players.get(id);
      if (!p) return;
      p.fxActive = false;
      p.fxFrom = { ...p.fx, t: performance.now() };
    },
    shake(id, v) { const p = players.get(id); if (p) p.shake = v || 0; },
    drums(id, parts) {
      const p = touch(id);
      if (!p) return;
      p.drums = new Set(parts);
      if (panels.get(p.role).focus === id) panels.get(p.role).d.setActive(p.drums);
    },
    frame(t = performance.now()) {
      for (const panel of panels.values()) {
        const p = players.get(panel.focus);
        if (p) {
          // meter fx: come sul controller, ritorno al neutro in ~600 ms dopo il rilascio
          if (!p.fxActive && p.fxFrom) {
            const k = Math.min(1, (t - p.fxFrom.t) / (FX_RESET_S * 1000));
            const n = NEUTRAL_FX[p.role];
            p.fx = { x: p.fxFrom.x + (n.x - p.fxFrom.x) * k, y: p.fxFrom.y + (n.y - p.fxFrom.y) * k };
            if (k >= 1) p.fxFrom = null;
          }
          panel.d.setMeters({ filter: p.fx.x, reverb: p.fx.y, vib: p.shake });
        } else {
          panel.d.setMeters({ filter: 0, reverb: 0, vib: 0 });
        }
        panel.d.frame();
      }
    },
  };
}
