# Superwhisper 1.6.5 (Windows): funzioni e stile, confronto con VoiceFlow

Analisi del 09/12/2026 sull'app installata in `%LOCALAPPDATA%\superwhisper`. Le fonti sono i file di configurazione, lo schema del database e l'interfaccia web estratta dalla WebView. Non è stato letto codice nativo.

## Architettura osservata
- **Tecnologia**: è un'app **Tauri** (Rust + WebView2), non Electron. Usa 9 finestre HTML: `main` (registratore), `onboarding`, `preferences`, `history`, `paywall`, `announcement`, `error`, `updater`, `index`.
- **Modelli**: trascrizione locale (modello `s1-mini` in formato GGUF, più Whisper e Parakeet) e cloud (Deepgram, ElevenLabs Scribe, Cohere). Un LLM opzionale riscrive il testo; i template chat sono in `resources/chat_templates`.
- **Dati**: SQLite con una tabella `recording` e indice di ricerca full-text (`recording_fts`) su testo grezzo e testo riscritto dall'LLM. Ogni registrazione ha una cartella con `Output.wav` e `meta.json`, che contiene modello, durata, tempo di elaborazione, testo grezzo, risultato, modalità e app attiva.
- **Modalità** (`modes/*.json`), una per file. Campi:
  - lingua, traduzione in inglese, modello voce e modello LLM;
  - `prompt` ed esempi;
  - contesto da selezione, appunti o app attiva;
  - `activationApps` / `activationSites`, cioè la modalità che si attiva da sola in una certa app o sito;
  - `autoPaste` e `autocapitalizeInsert`.
- **Impostazioni globali**: `replacements` (sostituzioni) e `vocabulary` separati dalle modalità.

## Funzioni (dai comandi interni e dalle etichette dell'interfaccia)
| Area | Superwhisper | VoiceFlow oggi |
|---|---|---|
| Scorciatoie | Avvia/ferma (`Ctrl+Space`), Push-to-talk (tieni premuto), **Annulla con `Esc`**, cambio modalità (`Ctrl+Shift+M`), tasto del mouse, tutte modificabili | Solo `Ctrl+Space` tenuto premuto, fisso |
| Finestra di registrazione | "Mini" o "Classic", sempre visibile o no, posizione salvata, onda audio, scorciatoie mostrate come tasti (`Ctrl` `Space`, `Esc`) | Pillola rossa/ambra senza scorciatoie |
| Icona nell'area di notifica | 4 stati: Pronto / Registrazione / Elaborazione / Completato | Icona fissa |
| Incolla | Incolla risultato, comportamento appunti (ripristina / non usare gli appunti), ritardo di ripristino | Incolla e ripristina gli appunti dopo 1,1 s (fisso) |
| Audio | Mette in pausa i media durante la dettatura, abbassa o alza il volume con dissolvenza, suoni di inizio e fine, rimozione dei silenzi, VAD | Niente |
| Storico | Finestra con ricerca, rielaborazione, eliminazione, durata di conservazione ("Keep recordings for"), dimensione della cartella | Salvato in `history.ts` ma **non visibile** nell'interfaccia |
| Vocabolario e sostituzioni | Aggiungi, rinomina, importa; sostituzioni separate dal vocabolario | `vocabulary.ts` esiste ma senza interfaccia; le modalità applicano solo il vocabolario |
| Statistiche | Parole totali, parole al minuto, minuti risparmiati, modalità più usata, app usate, condivisione su X, test di battitura | Niente |
| Modalità | Prompt LLM personalizzati, attivazione automatica per app o sito | 5 modalità fisse e deterministiche |
| Licenza e account | Licenza, paywall, organizzazione | Supabase (non configurato in desktop) |

## Stile
- **Font**: Inter (incluso nell'app); monospazio per i tasti.
- **Colore primario**: blu `#0091ff` (hover `#0082e6`, anello del focus `#0091ff40`). VoiceFlow invece usa il giallo `#ffd60a`, che resta il nostro marchio.
- **Tema scuro**:
  - finestra `#2c3038a1`, cioè traslucida con effetto Mica/Acrylic di Windows; senza effetti `#2a313ef6`;
  - superfici `#444445` e `#242424`, bordo `#474747`;
  - testo `#fff`, secondario `#f2f3f6`, terziario `#b0aeb0`.
- **Tema chiaro**: finestra `#f0f0f09e`, superficie `#fff` e `#f9f9f9`, bordo `#d9d9d9`, testo `#3b3b3b`.
- **Raggi**: 4 / 6 / 8 / 12 px. La finestra di registrazione ha angoli molto arrotondati (~20 px), testo grigio e tasti come etichette grigie in rilievo.
- **Tono**: minimale. Niente colori di stato pieni: la registrazione è indicata solo dal puntino rosso sull'icona.

## Cosa manca a VoiceFlow, in ordine di valore
I punti 1–4 sono stati implementati il 09/12/2026, compresa la scorciatoia personalizzabile (modificatori più lettera, cifra, Spazio o tasto F).

1. **Esc per annullare e modalità avvia/ferma** oltre al tieni premuto. Serve modificare solo `hotkey.ts`.
2. **Icona nell'area di notifica con lo stato** (pronta / registra / elabora). `tray.setImage` esiste già in Electron.
3. **Finestra Storico** sopra `history.ts` già esistente: lista, copia, elimina.
4. **Vocabolario e sostituzioni** nell'interfaccia, usando `vocabulary.ts` già esistente.
5. **Overlay in stile mini-recorder**: neutro, traslucido, con le scorciatoie mostrate.
6. Pausa dei media e suoni di inizio e fine.

Statistiche, LLM, modalità per app, licenza e modelli locali sono prodotti a sé: da decidere, non da copiare.
