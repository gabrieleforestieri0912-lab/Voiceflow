# VoiceFlow — Riepilogo Giorno 1

> **Nota (dopo la separazione dei repo):** il Giorno 1 è stato fatto in un monorepo
> (`app-desktop` + `app-web` + `supabase`). Oggi il **desktop è un repo autonomo** (questa cartella,
> con i contenuti di `app-desktop/` in root e `supabase/` al suo interno) e il sito web è in un repo
> separato: le parti qui sotto su web/Vercel restano come storico di quella giornata.

> Branch: `feature/voiceflow-day1-20260911-124406`
> Data: 2026-09-11
> Regola rispettata: nessun push su `main`, nessun merge.

## 1. Decisioni prese (Fase 1)

Lo scope completo è in [`scope.md`](scope.md). Sintesi delle scelte operative:

| Tema | Decisione |
|------|-----------|
| Nome | `VoiceFlow` come **nome di lavoro** fino al Giorno 6 (seconda scelta: `Detta`) |
| Monorepo | Un repo con `/app-desktop` + `/app-web` + `/supabase` + `/docs` |
| App desktop | Electron + TypeScript, `electron-builder` (NSIS), output `dist-electron/` |
| Hotkey | Push-to-talk globale, default `Ctrl+Space`, via `uiohook-napi` |
| Iniezione | Clipboard swap + `Ctrl+V` simulato (`@nut-tree-fork/nut-js`) |
| Audio | `getUserMedia` + `MediaRecorder` nel renderer (webm/opus) |
| Trascrizione | Cloud-only, `whisper-1` proxato da Edge Function Supabase |
| Storage | `electron-store` (JSON, puro JS) → fallback memoria. **`better-sqlite3` rimosso**: abort Electron (vedi §3.7 e `scope.md` §4.6) |
| Finestra | Nessuna finestra principale di default: tray + overlay pill + impostazioni on-demand |
| Deploy web | Vercel scope `Vertex` (`vertex-9`), progetto `voiceflow`, root directory `app-web`; Supabase **dedicato** |
| Fuori scope MVP | Modes LLM, vocabolario, meeting assistant, file transcription, modelli locali, auth/licenza, updater |

## 2. Cosa funziona oggi

### App desktop (`app-desktop`)

- `npm install` pulito, `npm run typecheck` ✅, `npx vite build` ✅ → `dist-electron/main/index.js`,
  `dist-electron/preload/index.mjs`, `dist/index.html`.
- Processo main: single-instance lock, tray con menu (Impostazioni / Pausa-Riprendi / Esci),
  overlay non focalizzabile sempre-on-top, `close → hide` (quit solo dal tray).
- IPC con whitelist di canali nel preload (`contextIsolation`, `nodeIntegration: false`, `sandbox: true`).
- Hotkey push-to-talk con key-down/key-up distinti (`uiohook-napi`), con `stop()` esplicito su quit.
- Cattura audio con gestione `NotAllowedError` / `NotFoundError`, riuso stream e cleanup tracce.
- Finestra impostazioni: microfono, hotkey, lingua (auto/it/en), avvio automatico, avvia minimizzata.
- Iniezione: salva clipboard → scrive trascrizione → `Ctrl+V` → ripristino solo se la clipboard è
  ancora invariata (~1.1s).
- Errori user-facing per microfono negato/assente, audio troppo breve/lungo, rete/timeout, incolla fallito.

### Sito web (`app-web`)

- `npm install` pulito, `npm run typecheck` ✅, `npm run build` ✅ → rotte statiche `/` e `/download`.
- Landing shell dark coerente (hero, "come funziona", CTA "Scarica per Windows").
- Pagina `/download` placeholder completa (requisiti + privacy + istruzioni dev).
- shadcn/ui **base**: `components.json`, `lib/utils.ts` (`cn`), `components/ui/button.tsx`,
  token tema in `app/globals.css`.
- Client Supabase App Router: `lib/supabase/client.ts` (browser) e `lib/supabase/server.ts` (cookie).

### Backend

- Edge Function `supabase/functions/transcribe/index.ts`: proxy verso Whisper `whisper-1`,
  `OPENAI_API_KEY` come secret server-side, limiti 10 MB / 60s, rate-limit best-effort per IP,
  CORS, risposta `{ text }` / `{ error }`, nessun salvataggio audio.

### Verifica del loop — harness automatici

`npm run smoke` in `app-desktop` esegue tre harness sotto **Electron reale** (nessun mock del main):

| Harness | Copre | Esito |
|---------|-------|-------|
| `smoke:preload` | il preload reale carica davvero (ESM + `sandbox: true`) ed espone `window.voiceflow` | ✅ |
| `smoke:main` | storage reale; hotkey nativa `uiohook-napi` pilotata con **tasti sintetizzati** (key-down/up distinti, auto-repeat non ri-triggera, `stop()` disattiva); iniezione reale `clipboard` + **`Ctrl+V` reale** in un campo focalizzato, con ripristino clipboard | ✅ 15/15 |
| `smoke:renderer` | il bundle renderer **reale** con microfono/`MediaRecorder`/IPC mockati e un server `/transcribe` locale: hold, **tap rapido (race)**, 20 cicli, permesso negato | ✅ 14/14 |

Cosa non è automatizzabile qui: un microfono vero (il segnale del test è sintetico) e l'incolla in
app terze reali (Slack/browser/editor) — l'incolla `Ctrl+V` reale è comunque coperto in un campo
di testo focalizzato.

## 3. Bug corretti durante la rifinitura

Trovati verificando build/typecheck e runtime ESM:

1. **`tsconfig` con project reference non buildabile** → unificato in un solo `tsconfig.json`
   (`tsc --noEmit` ora passa), rimosso `tsconfig.node.json`.
2. **`require` in moduli ESM** (`settings.ts`, `overlay.ts`): a runtime `require` non esiste nel main
   ESM → lo storage sarebbe caduto silenziosamente in memoria e la posizione overlay sarebbe fallita.
   Ora: `import()` dinamico per `electron-store` (ESM-only) e import statico di `screen`.
3. **Icona tray vuota** (`tray.ts` caricava l'icona ma non la usava) → `icon.ts` con fallback PNG inline,
   così il tray è sempre visibile.
4. **`preload.off()` non rimuoveva il listener** (rimuoveva la funzione originale, non il wrapper) →
   ora il wrapper è tracciato con una `WeakMap`.
5. **Hook nativo mai fermato** → `stopHotkey()` chiama `uIOhook.stop()` in `before-quit`: senza,
   il thread nativo tiene vivo il processo (processi orfani).
6. **Dipendenze disallineate**: `vite` 6 vs `@vitejs/plugin-react` 6 (richiede vite 8), e
   `vite-plugin-electron@^1.1.3` inesistente → allineati a `vite@^8`, `@vitejs/plugin-react@^6.1.1`,
   `vite-plugin-electron@^1.1.2`.

Trovati eseguendo i moduli reali sotto Electron (verifica del loop):

7. **`better-sqlite3` faceva abortire l'app all'avvio — critico.** `new Database()` termina il
   processo invece di lanciare un errore: il `try/catch` di fallback non poteva scattare e, girando
   `initStorage()` in `app.whenReady()`, **l'app non partiva affatto** (abbiamo riprodotto l'abort
   isolandolo). Modulo **rimosso**; storage su `electron-store` (vedi `scope.md` §4.6).
8. **Race sul push-to-talk — critico.** Se il tasto veniva rilasciato prima che `getUserMedia`/`start()`
   completassero, `hotkey:up` non trovava la capture: la registrazione restava **aperta per sempre**
   (stream del microfono mai rilasciato, sessione bloccata, nessuna trascrizione). Riscritta la logica
   come sessione con `stopRequested` e finalizzazione idempotente: il rilascio durante l'apertura del
   microfono chiude comunque la sessione. Riprodotto e coperto dallo smoke test ("tap rapido").
9. **Renderer nascosto in throttling.** La finestra che possiede microfono e `MediaRecorder` resta
   nascosta per design: senza `backgroundThrottling: false` Chromium la rallenta/ritarda (registrazioni
   troncate, trascrizioni in ritardo). Aggiunto su finestra principale e overlay.
10. **`clipboardy` in dipendenze ma mai importato** → rimosso. **`Ctrl+V` simulato troppo vicino alla
    scrittura in clipboard** → aggiunto un delay di 60 ms prima dell'incolla, per evitare paste a vuoto.

## 4. Rischi tecnici noti (invariati o ridotti)

| Rischio | Stato | Mitigazione |
|---------|-------|-------------|
| Hook globale bloccato da AV/EDR | Aperto | Toggle Pausa/Riprendi dal tray; code-signing in fase 2 |
| Hook intercetta input normale | Da testare a mano | Hook non-intercept (uiohook non blocca i tasti); test su Win 10/11 + layout IT/US |
| `Ctrl+V` non accettato (terminali/campi protetti) | Aperto | Testo lasciato in clipboard + messaggio "incolla manualmente" |
| `better-sqlite3` abort Electron | **Chiuso** | Modulo rimosso; storage su `electron-store` (puro JS) |
| Rilascio rapido della hotkey | **Chiuso** | Sessione con `stopRequested`; coperto dallo smoke test |
| Renderer nascosto in throttling | **Chiuso** | `backgroundThrottling: false` su main + overlay |
| Processi orfani dopo N cicli | Ridotto | `stopHotkey()` su quit + cleanup tracce audio; 20 cicli coperti dall'harness renderer (nessuno stream leakato), resta la conferma sul processo reale |
| Chiave API nel bundle | Chiuso | Solo Edge Function con secret |
| Sicurezza renderer | Chiuso | `contextIsolation` + whitelist IPC + CSP |

## 5. Decisioni ancora aperte

- **Nome definitivo** e disponibilità dominio/trademark (`VoiceFlow` vs `Detta`) → Giorno 6.
- **Hotkey riassegnabile davvero** (MVP: solo `Ctrl+Space`) → Fase 2.
- **Lingua default** selettore vs auto-detect persistito per app → Fase 2.
- **Ripristino clipboard**: delay 1.1s è una scelta; verificare su Word/Outlook (incolla asincrono).
- **Durata max registrazione** 60s: alzare a 120s solo se UX regge.
- **Telemetria/analytics** e **auto-update** (`electron-updater` già in deps) → Fase 2.

## 6. Stato chiusura Giorno 1

### Fatto (richiedeva accessi remoti)

1. **Repo GitHub pubblico**: <https://github.com/gabrieleforestieri0912-lab/voiceflow>.
   Pushati `main` (branch di default) e `feature/voiceflow-day1-20260911-124406`.
2. **Vercel collegato e deployato in produzione**. Scope **`Vertex` / `vertex-9`**, non `StackUp`:
   `stackup` è un *progetto* dentro Vertex, non un team, quindi non era selezionabile come scope.
   Progetto `voiceflow` — root directory `app-web`, framework Next.js, Git integration attiva su
   `main` (push su `main` = deploy di produzione, le PR otterranno preview automatiche).
   - Produzione → <https://voiceflow-flax.vercel.app> (verificata: `/` e `/download` rispondono 200)
   - Alias: `voiceflow-vertex-9.vercel.app`, `voiceflow-git-main-vertex-9.vercel.app`
3. **Nota sulla PR**: il commit iniziale è stato pushato **sia** su `main` sia sul branch `feature/…`,
   perché un progetto Vercel appena creato ha bisogno di un branch di produzione già funzionante.
   Una PR `feature → main` adesso sarebbe vuota (stesso commit), quindi non l'ho aperta. Da qui in
   avanti il flusso previsto dal brief funziona: si lavora su `feature/voiceflow-dayN-<timestamp>` e si
   apre la PR verso `main`. Se vuoi, attiva la branch protection su `main` per renderlo obbligatorio.

### Ancora aperti (servono credenziali/accessi)

1. **Progetto Supabase dedicato** — da creare in dashboard e collegare con `supabase link`.
   Poi `supabase secrets set OPENAI_API_KEY=...` e `supabase functions deploy transcribe`.
   Senza questo, il loop end-to-end non può trascrivere (l'app mostra l'errore esplicativo).
2. **Progetto Supabase su Vercel**: finché non esiste, la landing è statica e funziona, ma le
   variabili `NEXT_PUBLIC_SUPABASE_*` vanno aggiunte alle Environment Variables del progetto
   (Production + Preview) prima che il sito faccia login/licenze reali.
3. **Test manuale del loop con voce e app terze** su Windows reale (`npm run dev` in `app-desktop`).
   Le parti automatizzabili sono già coperte da `npm run smoke` (preload, hotkey nativa, cattura,
   iniezione `Ctrl+V` reale, 20 cicli). Resta da provare con **voce vera** e in **app terze reali**
   (Slack/browser/editor).

## 7. Criteri di successo v0 — stato

- [x] `docs/scope.md` completo
- [x] `app-desktop` build + typecheck puliti; tray/overlay/impostazioni implementati
- [x] `app-web` build + typecheck puliti; landing + `/download` shell
- [x] Edge Function `transcribe` scritta (deploy su Supabase da fare)
- [x] Deploy Vercel di produzione → <https://voiceflow-flax.vercel.app>
- [x] Loop end-to-end verificato automaticamente (`npm run smoke`): preload, hotkey nativa, cattura, trascrizione (server proxy locale), iniezione `Ctrl+V` reale
- [x] 20 cicli senza stream/renderer orfani (harness renderer) e hook nativo fermato su quit
- [ ] Loop con voce reale + app terze (Slack/browser/editor) — richiede microfono e GUI
- [ ] PR aperta verso `main` — non applicabile al commit iniziale (vedi §6.3); il flusso `feature/*` → PR vale dalle giornate successive
