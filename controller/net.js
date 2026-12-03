import { io } from 'socket.io-client';
import { MSG, VOLATILE } from '../shared/messages.js';

export function createNet({ onState, onConnection, onRejoin }) {
  const socket = io({ transports: ['websocket', 'polling'] });
  let joinInfo = null;
  let id = null;

  socket.on('connect', () => {
    onConnection?.(true);
    if (joinInfo) rejoin();
  });
  socket.on('disconnect', () => onConnection?.(false));
  socket.on(MSG.ROOM_STATE, (s) => onState?.(s));

  function rejoin() {
    socket.emit(MSG.JOIN, joinInfo, (res) => {
      if (res?.ok) { id = res.id; onConnection?.(true); onState?.(res); onRejoin?.(); }
      else onConnection?.(false);
    });
  }

  return {
    get id() { return id; },
    join(info) {
      return new Promise((resolve) => {
        joinInfo = info;
        const go = () => socket.emit(MSG.JOIN, info, (res) => {
          // il server può cambiare il nome (pN già preso): lo teniamo per le riconnessioni
          if (res?.ok) { id = res.id; info.name = res.name || info.name; onState?.(res); }
          else joinInfo = null;
          resolve(res || { ok: false, error: 'nessuna risposta' });
        });
        socket.connected ? go() : socket.once('connect', go);
      });
    },
    send(type, payload) {
      if (!joinInfo) return;
      if (VOLATILE.has(type)) socket.volatile.emit(type, payload);
      else socket.emit(type, payload);
    },
  };
}
