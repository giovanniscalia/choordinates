# Choordinates

Il telefono diventa un controller musicale spaziale: punti il telefono per scegliere un accordo, tocchi per suonarlo, trascini per filtro e riverbero, scuoti per il vibrato. L'audio gira solo sul computer (host).

## Avvio

```bash
npm install
npm run dev
```

Parte tutto con un comando (server Socket.IO su `:3000`, Vite HTTPS su `:5173`). In console trovi gli URL:

- **Host** (computer, proiettato): `https://localhost:5173/host/`
- **Controller** (telefono): `https://<IP-LAN>:5173/controller/`, oppure scansiona il QR mostrato sull'host.

C'è una sola stanza, sempre attiva: chi apre il controller entra lì. Key (nota + major/minor) e bpm si scelgono sull'host e valgono per tutti.

## Provare dal computer (senza telefono)

1. Apri l'host e clicca un punto qualsiasi della pagina: i browser sbloccano l'audio solo dopo un gesto; da lì audio e sequencer restano accesi.
2. Apri `https://localhost:5173/controller/` in un'altra scheda.
3. Scegli il ruolo, poi **enter** (senza sensori si attiva il fallback "sim").
4. Muovi il mouse sul modulo bussola (o usa le frecce sinistra/destra) per puntare; tieni premuta la **barra spaziatrice** per lo scuotimento; clicca e tieni premuto sul pad per suonare, trascina oltre 18 px per filtro/riverbero.

## Provare dal telefono

1. Telefono e computer sulla stessa rete Wi-Fi.
2. Scansiona il QR sull'host e accetta il certificato autofirmato (vedi sotto).
3. Scegli il ruolo, poi **enter**: qui si chiede il permesso dei sensori. Se lo neghi non si entra.
4. Tieni il telefono in verticale, schermo verso l'alto, bordo superiore verso l'accordo. Premi **cal** puntando davanti a te: quella direzione diventa il centro dell'arco (alla prima lettura viene calibrato in automatico).

## Ruoli

Un giocatore per strumento: se lo strumento scelto è già preso, il controller non entra e chiede di sceglierne un altro.

| ruolo | cosa fa |
|---|---|
| harmony | pad polifonico anni '80 (saw detunate, chorus Juno, hall; patch in `host/audio/patches.js`). I 7 accordi di settima dell'arco (es. in A major: Dmaj7, Amaj7, E7, Bm7, F♯m7, C♯m7, G♯ø) derivano dalla key dell'host. Punti l'accordo, tocchi per suonarlo (con un glide veloce dal precedente), trascini per filtro (X) e riverbero (Y), scuoti per il vibrato |
| bass | basso reese (due saw desintonizzate con un po' di drive + sub sinusoidale, patch in `host/audio/patches.js`), con un po' di sidechain sulla cassa. L'arco ha 3 settori: radice, terza e quinta dell'accordo che sta suonando harmony (senza accordi vale quello di tonica), così il basso sta sempre sull'accordo: col dito sul pad suona e tiene la nota puntata, puntandone un'altra scivola legato; se cambia l'accordo mentre tieni, passa alla stessa funzione nel nuovo accordo. Trascinando muovi solo il filtro (il basso non ha riverbero). **oct -/+** sposta l'ottava (da 0 a +3) |
| arp | arpeggio a sedicesimi, a tempo con il transport, sulle note dell'accordo che sta suonando harmony (1 3 5 7, a partire sempre dalla radice; senza accordi vale quello di tonica): quando cambia l'accordo, l'arpeggio lo segue al sedicesimo dopo. La bussola sceglie il pattern (up, down, up-dn, pedal sulla radice, skip), col dito sul pad suona; trascini per filtro e riverbero. **oct -/+** sposta l'ottava (da -1 a +1). Suono: pluck PWM con un filo di FM "vetro" due ottave sopra, highpass, chorus, ping-pong e riverbero (patch in `host/audio/patches.js`) |
| drums | campioni in `public/drums/` con pattern deep house (cassa dritta). Punti una parte (kick, rim, closed hat, open hat; il closed hat chiude l'open hat) e tocchi il pad per accenderne o spegnerne il pattern. Il sequencer gira sempre, al bpm dell'host |

Il logo dell'host va in `public/logo.png` (spazio quadrato sopra i giocatori).

## Struttura

- `server/` Express + Socket.IO: stanza unica (key, bpm, giocatori p1, p2, ...) e inoltro dei messaggi
- `controller/` pagina del telefono (bussola, pad, sensori); il display LCD condiviso con l'host è in `shared/display.js`
- `host/` audio (Tone.js, Tonal.js), quattro pannelli (uno per strumento, uguali al display del controller) e QR
- `shared/` scale (`keys.js`: toniche e modi), accordi per modo (`chords.js`), batteria (`drums.js`: campioni e pattern), messaggi, costanti, stile

## Alternativa: Cloudflare Tunnel o ngrok

Utile se il Wi-Fi isola i dispositivi o se non vuoi accettare il certificato:

```bash
npm run dev
cloudflared tunnel --url https://localhost:5173 --no-tls-verify
# oppure
ngrok http https://localhost:5173
```

Apri l'URL pubblico (https valido) per host e controller. Il QR usa l'indirizzo con cui hai aperto l'host, quindi aprilo dall'URL del tunnel, non da localhost.

## Problemi comuni

- **"Non sicuro" / certificato**: il certificato è autofirmato. Su Chrome: Avanzate, poi Procedi. Su Safari iOS: Mostra dettagli, poi Visita il sito web. Va accettato anche sul computer per l'host.
- **I sensori non funzionano**: servono HTTPS ("sensors need https" vuol dire che stai usando `http://`). Il permesso si chiede su **enter**: se l'hai negato vedi sotto.
- **iOS: permesso negato**: chiudi la scheda, vai in Impostazioni, Safari, Cancella dati sito (o riavvia Safari) e riprova; il permesso si richiede solo da un tap.
- **Nessun suono**: clicca una volta sulla pagina host (i browser bloccano l'audio finché non c'è un gesto) e controlla il volume.
- **"host offline"**: la pagina host deve essere aperta.
- **Il telefono non raggiunge il computer**: stessa rete Wi-Fi, firewall di macOS che consente Node, niente "isolamento client" sul router (altrimenti usa il tunnel).
- **Bussola storta su Android**: calibra il magnetometro (movimento a otto) e premi **cal**.
