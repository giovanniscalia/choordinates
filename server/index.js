import express from 'express';
import { createServer } from 'node:http';
import os from 'node:os';
import { Server } from 'socket.io';
import { MSG, FORWARDED, VOLATILE } from '../shared/messages.js';
import { ROLES, DEFAULT_BPM, MIN_BPM, MAX_BPM, clamp } from '../shared/constants.js';
import { validScale } from '../shared/keys.js';
import { SECTOR_COUNT } from '../shared/chords.js';

const PORT = Number(process.env.PORT) || 3000;
const ROOM = 'main'; // stanza unica, sempre attiva

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, { cors: { origin: true } });

/** Stato della stanza. bpm e scale li decide l'host; restano anche se l'host si ricarica. */
const room = { hostId: null, hosts: [], players: new Map(), bpm: DEFAULT_BPM, running: false, scale: validScale(null), chord: null };

export function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) out.push({ name, address: i.address });
    }
  }
  // en0 / wlan per primi
  out.sort((a, b) => Number(/^(en0|wl)/.test(b.name)) - Number(/^(en0|wl)/.test(a.name)));
  return out.map((o) => o.address);
}

const listPlayers = () => [...room.players.values()].map(({ id, name, role }) => ({ id, name, role }));
const broadcastPlayers = () => io.to(ROOM).emit(MSG.PLAYERS, listPlayers());
const roomState = () => ({ bpm: room.bpm, running: room.running, scale: room.scale, chord: room.chord, host: !!room.hostId });
const broadcastState = () => io.to(ROOM).emit(MSG.ROOM_STATE, roomState());

/** Nome automatico: il più basso libero tra p1, p2, ... */
function nextName() {
  const used = new Set([...room.players.values()].map((p) => p.name));
  for (let n = 1; ; n++) if (!used.has(`p${n}`)) return `p${n}`;
}

app.get('/api/info', (_req, res) => res.json({ ips: lanAddresses() }));
app.get('/api/name', (_req, res) => res.json({ name: nextName() }));

io.on('connection', (socket) => {
  // ---- host: l'ultima pagina host aperta prende il posto della precedente ----
  socket.on(MSG.HOST_CREATE, (_req, ack) => {
    ack = typeof ack === 'function' ? ack : () => {};
    room.hosts = room.hosts.filter((id) => id !== socket.id).concat(socket.id);
    room.hostId = socket.id;
    socket.join(ROOM);
    ack({ ok: true, players: listPlayers(), ...roomState() });
    broadcastState();
    console.log('[room] host connesso');
  });

  socket.on(MSG.HOST_STATE, (s) => {
    if (room.hostId !== socket.id) return;
    if (Number.isFinite(s?.bpm)) room.bpm = clamp(Math.round(s.bpm), MIN_BPM, MAX_BPM);
    if (typeof s?.running === 'boolean') room.running = s.running;
    if (s?.scale) room.scale = validScale(s.scale);
    // accordo seguito da bass e lead (indice nell'arco di harmony, null = tonica)
    if (s && 'chord' in s) room.chord = Number.isInteger(s.chord) && s.chord >= 0 && s.chord < SECTOR_COUNT ? s.chord : null;
    broadcastState();
  });

  // ---- controller ----
  socket.on(MSG.JOIN, (req, ack) => {
    ack = typeof ack === 'function' ? ack : () => {};
    if (!room.hostId) return ack({ ok: false, error: 'host offline' });
    room.players.delete(socket.id);
    const role = ROLES.includes(req?.role) ? req.role : 'harmony';
    const client = String(req?.client || '').slice(0, 40);
    // stesso telefono che si ricollega (il server può non aver ancora visto cadere la vecchia connessione):
    // la vecchia voce si toglie e il ruolo resta suo
    for (const [id, p] of room.players) {
      if (client && p.client === client) {
        room.players.delete(id);
        io.sockets.sockets.get(id)?.disconnect(true);
        if (room.hostId) io.to(room.hostId).emit(MSG.CHORD_OFF, { id });
      }
    }
    // un giocatore per strumento: se è già preso non si entra
    if ([...room.players.values()].some((p) => p.role === role)) {
      broadcastPlayers();
      return ack({ ok: false, error: `${role} taken: choose another role` });
    }
    let name = String(req?.name || '').trim().slice(0, 8);
    // nome vuoto, o automatico (pN) già preso: si assegna il primo libero
    const taken = [...room.players.values()].some((p) => p.name === name);
    if (!name || (/^p\d+$/.test(name) && taken)) name = nextName();
    const player = {
      id: socket.id,
      name,
      role,
      client,
    };
    room.players.set(socket.id, player);
    socket.join(ROOM);
    ack({ ok: true, id: socket.id, name, ...roomState(), players: listPlayers() });
    broadcastPlayers();
    console.log(`[room] + ${player.name} (${player.role})`);
  });

  for (const ev of FORWARDED) {
    socket.on(ev, (payload) => {
      if (!room.hostId || !room.players.has(socket.id)) return;
      const target = VOLATILE.has(ev) ? io.to(room.hostId).volatile : io.to(room.hostId);
      target.emit(ev, { ...(payload || {}), id: socket.id });
    });
  }

  socket.on('disconnect', () => {
    if (room.players.delete(socket.id)) {
      if (room.hostId) io.to(room.hostId).emit(MSG.CHORD_OFF, { id: socket.id });
      broadcastPlayers();
      console.log(`[room] - ${socket.id}`);
    }
    room.hosts = room.hosts.filter((id) => id !== socket.id);
    if (room.hostId === socket.id) {
      // se c'è ancora un'altra pagina host aperta, torna attiva lei
      room.hostId = room.hosts.at(-1) || null;
      if (room.hostId) io.to(room.hostId).emit(MSG.HOST_ACTIVE);
      else room.running = false;
      broadcastState();
      console.log(room.hostId ? '[room] host passato alla pagina precedente' : '[room] host disconnesso');
    }
  });
});

httpServer.listen(PORT, () => console.log(`[server] socket.io in ascolto su :${PORT}`));
