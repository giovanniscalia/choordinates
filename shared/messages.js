// Nomi dei messaggi Socket.IO.
// Controller -> host (inoltrati dal server, con { id } del giocatore aggiunto al payload).

export const MSG = {
  JOIN: 'join', // { role, name, client } client = id del telefono, stabile tra le riconnessioni -> ack { ok, id, name, ...stato stanza }
  CHORD_ON: 'chord:on', // { index }
  CHORD_OFF: 'chord:off', // (nel ruolo bass/lead rilascia la nota)
  FX_START: 'fx:start',
  FX: 'fx', // { x, y } normalizzati 0-1
  FX_END: 'fx:end',
  SHAKE: 'shake', // { intensity } 0-1
  AIM: 'aim', // { angle, sector, octave } angolo 0-180 calibrato, settore puntato, ottava (bass/lead)
  BASS_NOTE: 'bass:note', // { index, octave } settore puntato della pentatonica dell'accordo (bass e lead)
  DRUM_SET: 'drum:set', // { parts: [indici delle parti accese] }

  // Host <-> server
  HOST_CREATE: 'host:create', // -> ack { ok, players, ...stato stanza }
  HOST_STATE: 'host:state', // { bpm, running, scale: { tonic, mode }, chord } chord = accordo seguito da bass e lead
  HOST_ACTIVE: 'host:active', // server -> host: sei di nuovo l'host attivo (un altro host si è chiuso)
  // Server -> tutti nella stanza
  PLAYERS: 'players', // [{ id, name, role }]
  ROOM_STATE: 'room:state', // { bpm, running, scale, chord, host }
};

/** Eventi che il server inoltra dal controller all'host. */
export const FORWARDED = [
  MSG.CHORD_ON,
  MSG.CHORD_OFF,
  MSG.FX_START,
  MSG.FX,
  MSG.FX_END,
  MSG.SHAKE,
  MSG.AIM,
  MSG.BASS_NOTE,
  MSG.DRUM_SET,
];

/** Eventi continui: se si perdono non è grave. */
export const VOLATILE = new Set([MSG.FX, MSG.SHAKE, MSG.AIM]);
