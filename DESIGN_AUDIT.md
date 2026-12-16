# Design audit: Choordinates

Stato: **Fase 1 (analisi) e Fase 2 (direzione) completate, in attesa di approvazione.** Nessun file di codice è stato modificato.

Screenshot "prima" in `design-review/before/` (Chrome headless via Playwright, DPR 2, istanza isolata server `:3100` / Vite `:5174`, per non toccare la stanza in uso):

| file | cosa mostra |
|---|---|
| `host-empty-1440.png`, `host-players-1440.png` | host senza giocatori e con 4 giocatori (harmony, bass, lead, drums) |
| `host-1024.png`, `host-768.png`, `host-390.png` | host alle larghezze minori |
| `controller-lobby-390.png`, `controller-lobby-error-390.png`, `controller-lobby-1440.png` | lobby, stato di errore ("bass taken"), lobby da desktop |
| `controller-play-{harmony,bass,drums}-390.png`, `controller-play-harmony-drag-390.png` | schermata di gioco per ruolo, e harmony durante il trascinamento fx |
| `controller-play-lead-1440.png` | controller da desktop (fallback "sim") |

---

## 1. Progetto

- **Stack**: Vite 8 (multi-page: `index.html` → redirect, `host/`, `controller/`), JS vanilla ES modules, Express + Socket.IO (`server/`), Tone.js / Tonal.js per l'audio. Nessun framework UI, nessun preprocessore: **CSS nativo**, già organizzato a token in `:root`.
- **File di stile**
  - `shared/te.css`: token e "materiali" condivisi (`.module`, `.slot`, `.bezel`, `.lcd`, `.key`, `.cell`, `.meter`)
  - `shared/display.css`: display LCD con l'arco (usato da controller e host)
  - `host/style.css`: layout host (palco con 4 pannelli + colonna laterale)
  - `controller/style.css`: lobby, schermata di gioco, pad
- **Markup generato in JS** con attributi di stile scritti a mano: `shared/display.js` (SVG dell'arco, aghi), `controller/pad.js` (canvas della scia), `host/main.js` (colori del QR), `shared/constants.js` (`PLAYER_COLORS`).
- **Schermate**: host (proiettato, desktop), controller lobby, controller play (4 varianti di ruolo: harmony, bass, lead, drums).
- **Script**: solo `build` (nessun lint né test nel progetto).

## 2. Inventario del design system attuale

### Colori (21 valori esadecimali distinti)
Token dichiarati in `shared/te.css:2-11`: `--body #DCDDDE`, `--surface #E6E7E8`, `--slot #1C1C1C`, `--accent #FF5B1A`, `--cap #F4F4F1`, `--ink #3A3A3A`, `--lcd-bg #C8D3D6`, `--lcd-px #1E2427`, `--edge #8D8E90`.

Scritti a mano e duplicati:
| valore | dove | note |
|---|---|---|
| `#FF5B1A` ×6 | `shared/display.js:95,99,102`, `controller/pad.js:37`, `shared/constants.js:37` | duplica `--accent` |
| `#1E2427` ×4 | `shared/display.js:59,64,102` | duplica `--lcd-px` |
| `#C8D3D6` | `shared/display.js:96` | duplica `--lcd-bg` |
| `#1C1C1C`, `#F4F4F1` | `host/main.js:91` (QR), `shared/constants.js:37` | duplicano `--slot`, `--cap` |
| `#9a9b9c` ×2 | `controller/style.css:70,91` | grigio "muted" non tokenizzato |
| `#6B6F72` | `shared/constants.js:37` | altro grigio |
| `#6a6a6acc`, `#3a3a3a88` | `controller/style.css:66`, `shared/te.css:100` | puntini del pad e guide |
| `#1e242744` | `controller/style.css:29` | filetto nel messaggio LCD |
| `#00000026` ×3, `#00000040` ×2, `#00000066` ×2, `#000000b3`, `#ffffffb0` ×2, `#ffffffaa`, `#ffffff` ×2 | `shared/te.css`, `controller/style.css` | ombre e luci, tutte diverse |
| `#DCDDDE` | `controller/index.html:6` (theme-color) | ok, ma non legato al token |

In più ci sono **5 livelli di opacità diversi** usati come grigi: 0.12, 0.18, 0.35, 0.4, 0.45, 0.5, 0.75, 0.85, 0.95 (`te.css:94,107`, `display.css:22`, `host/style.css:10,26,41,42,44`, `controller/style.css:79,84`).

### Tipografia
- Famiglie: `--font-label` Inter Tight (solo peso 400 caricato) e `--font-lcd` VT323. **Silkscreen viene scaricato** (`host/index.html:9`, `controller/index.html:11`) **ma non è mai usato** (è solo un fallback): una richiesta di rete inutile.
- Tutto in minuscolo (`te.css:24`), `letter-spacing` 0.03em / 0.06em / 0.15em / 0.05em.
- **13 dimensioni diverse**: 10, 11, 15, 16, 18 (×3), 22, 26, 28, 42, 44, 64 px + due `clamp()` (`host/style.css:12,15`) + dimensioni SVG (8, 10, 11, 19, 22, 24, 30) in `display.js`.
- `line-height: 1` su tutto (`te.css:22`): giusto per etichette e LCD, mai problematico qui perché non c'è testo lungo.

### Spaziature (~30 valori distinti)
`gap`: 2, 4, 5, 6, 8, 10, 12, 14, 16. `padding`: 3, 4, 5, 6, 8, 10, 12, 13, 14, 16, 18 e combinazioni asimmetriche (`8px 8px 6px`, `4px 6px 3px`, `14px 12px 10px`, `0 0 4px 18px`). Esistono un ritmo a 4 e uno a "quasi 4" (5, 6, 10, 13, 14, 18) mescolati.

### Raggi, bordi, ombre
- Raggi: 2, 4, 6, 8, 10, 12 px + 50% (7 valori).
- Spessori delle cornici nere: `.bezel` 4px (`te.css:44`), `.panel-bezel` 5px (`host/style.css:8`), input 4px simulati con `box-shadow` spread (`controller/style.css:38`).
- Ombre: 7 ricette distinte (module, slot, bezel, lcd, key, key:active, input).

### Movimento
- `.key`: `transform` + `box-shadow` 90ms ease-out (`te.css:76`): l'unica micro-interazione vera, ed è bella.
- meter 60ms linear, settore 60ms linear, cursore 80ms: feedback "strumentale" quasi istantaneo, corretto.
- Aghi interpolati a mano in JS (`display.js:218`).
- **Niente** su: hover, focus, cambio lobby → gioco (switch secco di `hidden`), comparsa del messaggio di lobby (salto di layout), LED del beat (on/off secco), pannelli host vuoto ↔ attivo. Nessun `prefers-reduced-motion`.

### Componenti ricorrenti e varianti
| componente | varianti attuali |
|---|---|
| tasto `.key` | altezze 26 (`controller/style.css:59`), 30 (default), 38 (host), 40 (`.wide`), 44 (ruoli); padding 0/4/12/13 px; font 11 o 18 px |
| cornice LCD | `.bezel` (4px), `.panel-bezel` (5px, raggio 10), `.lcd-input` (finta cornice con box-shadow) |
| etichetta | `.label` 10px, `body` 11px, `.pad-label` 10px grigio, `.label.sect` con margine |
| LED | `.key .led` 4px, `.status .dot` 7/10px, `.led-beat` 10px, `.players .chip` 10px quadrato |
| slot nero | `.slot` (pad, QR), `.bezel` |

## 3. Personalità (da preservare e rafforzare)

1. **È un oggetto, non una pagina.** Alluminio opaco, slot neri incassati, display LCD riflettente azzurro-grigio: un sintetizzatore tascabile in stile industrial design anni '80/2010. Il colore di fondo non è "grigio web", è metallo.
2. **Un solo arancione.** `#FF5B1A` è il segnale: ago, LED acceso, accordo che suona, cursore fx, scia. Tutto il resto è monocromo.
3. **Due voci tipografiche.** La serigrafia (Inter Tight, minuscolo, piccola e spaziata) dice *cosa è* un controllo; l'LCD a pixel (VT323) dice *cosa sta succedendo*. Il contrasto tra le due è il cuore dell'identità.
4. **Fisicità dei controlli.** Tasti con corsa (si abbassano di 2px), LED nell'angolo, il puntino di riferimento sotto ogni controllo (`.cell::after`), i meter a segmenti, l'arco con tacche maggiori e minori, la griglia a puntini del pad.
5. **Tono asciutto.** Abbreviazioni da pannello (`flt`, `rev`, `vib`, `cal`, `oct`, `kck`, `c.h`), tutto minuscolo, nessuna frase di troppo.

## 4. Problemi, per impatto

### Alto
1. **Host non responsive sotto ~1100px.** Colonna fissa a 330px + griglia 2×2 (`host/style.css:3,7`): a 768px i pannelli sono strisce verticali con l'arco minuscolo e lo stato tagliato ("harmony a ma", "drums no pl"); a 390px il layout si sovrappone (`host-390.png`). L'host è proiettato, ma un portatile da 13" o una finestra affiancata ci arrivano facilmente.
2. **QR deformato.** A 1024 e 768px il QR è più alto che largo (`host-1024.png`): `width:100%` + `max-width` + `height:auto` (`host/style.css:28`) combinati con le dimensioni in linea del canvas. Un QR non quadrato può non essere letto: è il primo punto d'ingresso dell'app.
3. **Collisioni nell'LCD.** L'ago passa sopra il nome grande dell'accordo/nota (`C♯`, `Bm7`, `rim`) e copre "on/off" nelle drums (`display.js:83-84,94`: il layer degli aghi è disegnato dopo il testo, nella stessa zona). Le legende dei meter si toccano: "fltrev" invece di "flt rev" (`display.css:11-13`: colonne da 9px, testo da 11px).
4. **Accessibilità e interazione**
   - nessuno stile di focus: `outline: none` sull'input (`controller/style.css:40`), nessun `:focus-visible` sui tasti. Sull'host (usato con mouse e tastiera) non si vede dove si è;
   - target touch sotto i 44px: `cal`, `oct -`, `oct +` sono alti **26px** (`controller/style.css:59`), il tasto standard 30px;
   - testi a 10px (`.label`, `.pad-label`) su uno schermo proiettato sono illeggibili dal fondo della stanza;
   - pannello host vuoto a `opacity: 0.35` (`host/style.css:10`): "no player" scende a circa 2.5:1;
   - arancione sull'LCD a 2.0:1 (ago, LED di stato): sotto il 3:1 richiesto per elementi grafici. L'ago è spesso e regge, il pallino di stato da 7px meno.

### Medio
5. **Troppe masse nere in competizione sull'host.** 4 cornici da 5px + 4 cornici laterali + lo slot nero del QR (il blocco scuro più grande della colonna) tirano l'occhio lontano dai pannelli, che sono il contenuto.
6. **Incoerenza dei valori**: 21 colori esadecimali, 13 dimensioni di testo, ~30 spaziature, 7 raggi, 5 altezze di tasto (vedi §2). Non si vede a colpo d'occhio, ma si sente: allineamenti "quasi" giusti.
7. **Input fuori griglia.** La cornice dell'input nome è un `box-shadow` con spread 4px: sporge di 4px a sinistra e a destra rispetto al display del titolo e ai tasti (`controller/style.css:38`, si vede in `controller-lobby-390.png`).
8. **Cambi di stato bruschi.** Lobby → gioco istantaneo; il messaggio di errore della lobby spinge giù tutto il layout (`controller/style.css:29`, `controller-lobby-error-390.png`); nessun hover sui tasti dell'host.
9. **Lobby su telefono**: un vuoto di ~800px tra i ruoli e "enter" (`controller-lobby-390.png`). "enter" in basso va bene per il pollice, ma il resto è appeso in alto senza un centro.

### Basso
10. **Gerarchia delle etichette piatta**: header `choordinates` (11px) e intestazioni di sezione `players`, `bpm` (10px) sono indistinguibili.
11. **Controller da desktop** (fallback sim, `controller-play-lead-1440.png`): arco minuscolo in una striscia di 2400px e pad enorme. È uno scenario di sviluppo, basta limitare la larghezza.
12. **Pannelli host alti e stretti**: l'arco si ancora in basso (`preserveAspectRatio="xMidYMax"`) e lascia metà LCD vuota sopra.
13. **Dettagli mancanti**: nessuna favicon, nessun `::selection`, placeholder "logo" visibile sul proiettore finché manca `public/logo.png`, font Silkscreen scaricato inutilmente.
14. `user-scalable=no` sul controller (`controller/index.html:5`): normalmente è un problema di accessibilità, qui è voluto (è uno strumento a tocco continuo). Lo lascio, lo segnalo e basta.

Refusi: nessuno trovato nei testi dell'interfaccia.

---

## 5. Direzione proposta

### Principi
1. **Rifinire il materiale, non aggiungerne.** Ogni schermata è un oggetto fisico: niente nuove superfici, card, gradienti o effetti. Si lavora su proporzioni, spessori, allineamenti e luce.
2. **L'arancione è un segnale, non una decorazione.** Appare solo per ciò che è vivo: connesso, suona, selezionato, fx attivo, focus. Se non comunica uno stato, non è arancione.
3. **Serigrafia per i nomi, LCD per i valori.** Inter Tight dice cosa è un controllo, VT323 dice cosa succede. Mai invertire i ruoli.
4. **Il movimento è meccanico.** Corsa dei tasti, LED che si accende e sfuma, display che si "accende". Il feedback legato al suono resta istantaneo (≤ 60ms); il resto si muove poco e con decisione.

### Design token

**Spaziatura** (base 4): `--s-1: 4px` `--s-2: 8px` `--s-3: 12px` `--s-4: 16px` `--s-5: 24px` `--s-6: 32px` `--s-7: 48px`. I 2px restano solo dentro l'LCD (gap dei segmenti), come dettaglio del "pixel".

**Tipografia**: 2 famiglie (Inter Tight 400 e 500, VT323 400 = 3 pesi in tutto; via Silkscreen).
| token | valore | uso |
|---|---|---|
| `--t-micro` | 10px / 0.08em | legende meter, punti sotto i tasti, label del pad |
| `--t-label` | 12px / 0.06em | etichette di sezione (`players`, `bpm`, `name`, `role`) |
| `--t-key` | 13px / 0.03em | testo dei tasti |
| `--t-head` | 12px, peso 500, 0.12em | marchio `choordinates` in testata: stessa taglia delle label, distinto da peso e spaziatura |
| LCD `--lcd-s` / `-m` / `-l` / `-xl` / `-xxl` | 16 / 24 / 32 / 48 / 64px | scala ~×1.33-1.5; sull'host la stessa scala via `clamp()` in `vh` |

`font-variant-numeric: tabular-nums` su bpm, ottava e valori numerici (VT323 è già monospaziato: serve solo sulla serigrafia).

**Palette**
| ruolo | token | valore |
|---|---|---|
| corpo | `--body` | `#DCDDDE` |
| modulo | `--surface` | `#E6E7E8` |
| tasto | `--cap` | `#F4F4F1` |
| bordo del tasto | `--edge` | `#8D8E90` |
| testo | `--ink` | `#3A3A3A` (9.2:1) |
| testo secondario | `--ink-muted` | `#62666A` (4.7:1 su surface): **nuovo**, sostituisce `#9a9b9c`, `#6B6F72` e le opacità come grigio |
| slot | `--slot` | `#1C1C1C` |
| testo su slot | `--slot-ink` | `#8A8C8E` (5.0:1) |
| LCD | `--lcd-bg` / `--lcd-px` / `--lcd-ghost` | `#C8D3D6` / `#1E2427` / `lcd-px` al 14% (segmenti spenti) |
| accento | `--accent` | `#FF5B1A` (invariato) |

**Semantica senza nuovi colori**, coerente con l'hardware: *ok / attivo* = LED arancione; *errore / avviso* = riga LCD invertita (pixel scuri, testo chiaro) con un LED arancione lampeggiante una volta; *disabilitato* = tasto senza corsa e testo `--ink-muted`; *vuoto* = LCD "spento" (segmenti ghost), non opacità su tutto il pannello.

Per il 3:1 dell'arancione sull'LCD: contorno di 0.6px `--lcd-px` sotto ago e LED di stato (come già fanno gli aghi chiari, `display.js:102`). Il colore non cambia.

**Raggi**: `--r-s: 4px` (LCD interno, chip), `--r-m: 8px` (slot, bezel, tasti), `--r-l: 14px` (moduli).

**Ombre** (materiale, non profondità):
- `--sh-module`: luce in alto 1px + ombra di contatto 1px (com'è oggi, unificata);
- `--sh-key` / `--sh-key-down`: corsa del tasto (2px di bordo + ombra morbida 3px);
- `--sh-inset`: incasso di slot e LCD (una sola ricetta per entrambi).

**Movimento**
| token | valore | uso |
|---|---|---|
| `--d-instant` | 60ms linear | settori, meter, LED del beat: feedback del suono |
| `--d-press` | 90ms | corsa dei tasti (invariata) |
| `--d-ui` | 160ms | hover, focus, LED che si spengono, cambio colore |
| `--d-enter` | 320ms | lobby → gioco, accensione dei pannelli, messaggio di lobby |
| `--ease-out` | `cubic-bezier(0.2, 0, 0, 1)` | entrate e stati |
| `--ease-press` | `cubic-bezier(0.3, 0, 0.5, 1)` | corsa del tasto |

`prefers-reduced-motion`: restano solo i feedback istantanei e i cambi di colore; via traslazioni, dissolvenze d'entrata e sfumature.

### Prima e dopo, a parole

**Host (proiettato)**
- *Prima*: quattro LCD con cornici nere da 5px, una colonna laterale dove il blocco nero del QR è la cosa più pesante della pagina, etichette a 10px illeggibili da lontano, pannelli vuoti sbiaditi in blocco, layout rotto sotto i 1100px e QR deformato.
- *Dopo*: i pannelli sono il soggetto (cornice a 4px, raggio coerente, arco centrato meglio nello spazio verticale). Il QR sta su un'etichetta chiara color `--cap`, come un adesivo sull'alluminio: si legge meglio e smette di competere. Etichette a 12px, marchio in testata con peso e spaziatura propri. Un pannello vuoto mostra un LCD "spento" (segmenti ghost leggibili) e si accende con una breve dissolvenza quando arriva un giocatore. Sotto 1100px la colonna diventa una barra orizzontale sotto il palco; sotto 700px tutto si impila con scroll. QR sempre quadrato.

**Controller: lobby**
- *Prima*: display del titolo, input che sporge di 4px, ruoli, poi un vuoto e "enter" in fondo; l'errore spinge giù il layout.
- *Dopo*: input con una cornice vera allineata al pixel col display; spazio riservato al messaggio LCD (nessun salto). Ruoli e nome raggruppati otticamente nel terzo centrale, "enter" resta sotto il pollice. Il ruolo selezionato accende il LED con una breve sfumatura; l'errore inverte la riga LCD. Il focus della tastiera si vede: anello arancione da 2px staccato di 2px, come un LED di selezione. Su desktop la lobby è larga al massimo ~420px, centrata.

**Controller: gioco (harmony, bass, lead)**
- *Prima*: ago sopra il nome dell'accordo, legende "fltrev" attaccate, tasti `cal` e `oct` da 26px, label del pad a 10px grigio non tokenizzato.
- *Dopo*: nome e grado dell'accordo sempre leggibili (l'ago passa sotto un alone `--lcd-bg` attorno al testo, come fa già il nome dei giocatori, `display.css:24`); legende separate; tasti da 44px con la stessa corsa; label del pad in `--slot-ink`. Entrata dalla lobby: il modulo bussola e il pad salgono di 8px e compaiono in sequenza (320ms, 40ms di sfasamento). Il cursore del pad compare con una piccola scala (0.9 → 1) oltre all'opacità.

**Controller: drums**
- *Prima*: "on" coperto dall'ago, messaggio del pad corretto ma senza transizione tra on e off.
- *Dopo*: stato on/off sopra lo spazio dell'ago; nel pad il nome passa da `--cap` ad arancione con una sfumatura di 160ms, e il tocco dà un breve "flash" del bordo dello slot (solo opacità).

### Cosa non cambia
Palette di base, le due famiglie di font, il minuscolo, l'arco, i meter a segmenti, la griglia a puntini del pad, i puntini sotto i controlli, la corsa di 2px dei tasti, la logica, i testi e i colori dei giocatori (solo spostati sui token CSS dove possibile).

### Piano della Fase 3 (dopo il tuo ok)
Un commit per fase: 1 token → 2 tipografia → 3 layout e responsive host → 4 componenti e stati → 5 riduzione → 6 movimento → 7 dettagli (focus, selezione, favicon, vuoti) → 8 verifica a 390/768/1024/1440 + `npm run build`, screenshot "dopo" in `design-review/after/`.
