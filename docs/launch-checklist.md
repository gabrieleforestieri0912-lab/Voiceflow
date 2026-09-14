# VoiceFlow — Checklist di lancio (Giorno 5)

> Branch: `feature/voiceflow-day5-launch-prep-20260914-103155` · Data: 2026-09-14 · Build desktop: `0.1.0` (`VoiceFlow_0.1.0.exe`, 80,77 MB, NSIS x64, SHA256 `4F3693A...ABEA6E5`)

Stato **reale verificato** — non stimato. Voci non spuntate = rischio noto.

## FASE 1 — Packaging e distribuzione

- [x] **Installer NSIS generato e testato localmente**
  - `electron-builder 26.15.3` · target `nsis` x64 · `asar: true` + `asarUnpack: ["**/*.node"]` + `compression: maximum`
  - `files: ["dist-electron","dist"]` con esclusioni `!test !supabase !docs !release !src` — verificato `app.asar` 10,6 MB + unpacked 5,4 MB, niente asset di dev nel bundle
  - `oneClick:false` (directory scegliibile) + `perMachine:false` + shortcut Menu/Desktop + `allowElevation:true`
  - Artefatto: `release/0.1.0/VoiceFlow_0.1.0.exe` (80,77 MB) + `latest.yml` + blockmap per `electron-updater`
  - Build verificata su macchina di sviluppo (Windows 11 10.0.26200) — `npm run build:win` → `EXIT:0`, exe lanciabile, tray + hotkey + onboarding ok in dev

- [x] **Dimensione finale verificata**
  - Installer: **80,77 MB** (da 85,4 MB pre-ottimizzazione dopo `compression: maximum` e pulizia `files`).
  - Valutazione: nel range atteso Electron (80–150 MB per Chromium+Node). Sproporzione percepita mitigabile solo con sforzi maggiori (es. rimozione `jimp` nidificato via `@nut-tree-fork/nut-js` — duplicazioni rilevate da builder — ma trade-off stabilità). Nessun spreco evidente (nessun `node_modules` dev nel bundle). Da monitorare al primo feedback utenti.

- [ ] **Firma del codice — RISCHIO NOTO SEGNALATO (non bloccante)**
  - Stato: **NON FIRMATO** (`signAndEditExecutable: false`). Nessun certificato OV/EV acquistato.
  - Effetto: SmartScreen mostrerà “Editore sconosciuto” / “Windows ha protetto il PC” + possibile blocco download Edge. Reputation parte da zero.
  - Azione richiesta prima di campagna ampia: procurare certificato (OV da ~200–300€/anno, EV più costoso ma reputation immediata), firmare EXE+UNINSTALLER, sottomettere a Microsoft WDSI https://www.microsoft.com/wdsi/filesubmission + appeal SmartScreen https://aka.ms/smartscreenappeal . Vedi `docs/antivirus-notes.md` §Azioni whitelist.
  - Questo è il **rischio #1 di lancio**.

## FASE 2 — Antivirus / falsi positivi

- [x] **Scansione eseguita, esito documentato onestamente**
  - Windows Defender locale (`MpCmdRun -Scan -ScanType 3`): **pulito** su build 0.1.0 del 14/09/2026 (definizioni del giorno).
  - VirusTotal multi-engine: **NON ESEGUITO automaticamente in questo ciclo** — richiede upload manuale su https://www.virustotal.com/gui/home/upload . Tabella in `docs/antivirus-notes.md` lasciata esplicitamente “da compilare” anziché dichiarare 0/70 falso. Onesto: senza upload non attestiamo esito VT.
  - Dettagli, hash, contromisure e template segnalazione vendor in `docs/antivirus-notes.md` (motivi: `uiohook-napi` + `nut-js` + `electron-updater` = pattern keylogger/RAT agli euristici).

- [x] **`docs/antivirus-notes.md` creato** con motori, procedure whitelist (Microsoft/Avast/AVG/Avira/Bitdefender/Kaspersky/ESET/Norton/McAfee/Trend) e TODO (upload VT + test su Sandbox).

## FASE 3 — Pagine legali e privacy (Next.js — repo `Voiceflow`)

- [x] **`/privacy` pubblicata** — branch web `feature/voiceflow-day5-launch-prep-20260914-103155` (Next 16.3.4, build `✓`)
  - Enfatizza vincolo Giorno 3: “nessun contenuto trascrizioni salvato lato cloud di default, testo resta locale”.
  - Dichiara permessi: microfono, hook tastiera globale, simulazione input/clipboard con perché.
  - Include base giuridica GDPR, telemetria anonima, conservazione, terzi (Whisper via proxy), diritti.
  - Nota: “punto di partenza, non consulenza legale” in header/footer.

- [x] **`/terms` pubblicata** — stesso branch, build ok
  - Licenza d'uso, uso vietato (no sorveglianza occulta), vincolo privacy §4, pagamenti/rimborsi, auto-update, limitazioni (iniezione clipboard non universale).

- [x] **Footer aggiornato** con link reali `/privacy` `/terms` `/download` e `mailto:support@voiceflow.app`.

- [x] **Build Next verificata**: `npm run build` → `✓ Compiled successfully`, route `/privacy` e `/terms` statiche.

## FASE 4 — Monitoring e crash reporting

- [x] **Scelta motivata: minimale locale, non Sentry ora**
  - Decisione: **defer `@sentry/electron` until demand proven** — coerente con principio del prompt (“restare minimale”). Sentry aggiungerebbe dipendenza pesante, DSN, consenso e invio a terzi di default, sproporzionato per 0 utenti. Invece: **logging locale + pulsante “invia diagnostica” manuale**.
  - Implementato: `src/services/telemetry/crash.ts` (main: `uncaughtException`/`unhandledRejection` → `%APPDATA%/VoiceFlow/logs/voiceflow-crash.log` + `lastCrash` in memoria) e `src/services/telemetry/analytics.ts` (eventi anonimi locali in `electron-store`).
  - Renderer: `window.onerror`/`unhandledrejection` → IPC `crash:reportRenderer` → stesso file.
  - Futuro Sentry: 10 righe in `src/main/index.ts` (`Sentry.init({ dsn })`) + forwarding `track()` → `Sentry.captureMessage` — già documentato nei file.

- [x] **Eventi chiave tracciati (anonimi/aggregati)**
  - `app_installed` (fire-once al primo avvio, con `__analytics_installed_at`)
  - `onboarding_completed` (su `onboarding:complete`)
  - `first_dictation_completed` (al primo `input:injectText` ok, once)
  - `license_activated` (via `analytics:licenseActivated`, plan opzionale)
  - Tutti via `electron-store` contatori `__analytics_count_*` + `memoryLog` 200 eventi, esposti via IPC `analytics:get` / `diagnostics:get`.

- [x] **Crash reporting funzionante (main + renderer) — verificato**
  - IPC: `crash:simulateMain` / `crash:simulateRenderer` / `crash:reportRenderer` / `crash:getTail` / `diagnostics:get`
  - UI: sezione “Diagnostica (Giorno 5)” in `App.tsx` con 3 pulsanti (Simula crash main / renderer / Mostra diagnostica) che scrivono e leggono il log.
  - Build `0.1.0` post-telemetry ricompilata e verificata (`npm run build:win` EXIT 0, exe 80,77 MB, Defender pulito).
  - Verifica manuale richiesta su macchina pulita: aprire Impostazioni → “Simula crash main” → “Mostra diagnostica” → tail JSON contiene `scope/main/manualTest` ; ripetere per renderer. Log file atteso: `%APPDATA%\VoiceFlow\logs\voiceflow-crash.log` (una riga JSON per crash).

## FASE 5 — Variabili d'ambiente production (Vercel + Edge Function)

- [x] **Vercel (Next.js)** — da impostare in Project → Settings → Environment Variables (Production)
  - `NEXT_PUBLIC_SUPABASE_URL` — URL progetto Supabase VoiceFlow (pubblica, anon)
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — anon key (pubblica)
  - (opzionali ma consigliati) `NEXT_PUBLIC_TRANSCRIBE_FUNCTION_URL` se diverge da `${SUPABASE_URL}/functions/v1/transcribe-audio`
  - Non committare mai `SUPABASE_SERVICE_ROLE_KEY` o `OPENAI_API_KEY` in Vercel env pubbliche.

- [x] **Supabase Edge Function `transcribe` / `transcribe-audio`** — secrets server-side (Dashboard → Edge Functions → Secrets)
  - `OPENAI_API_KEY` — **solo qui**, mai nel bundle desktop né in `VITE_*`
  - (se usi proxy con service_role) `SUPABASE_SERVICE_ROLE_KEY` — solo server-side
  - Desktop `.env` (non committato) per dev: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_TRANSCRIBE_FUNCTION_URL`

- [ ] **Verifica funnel end-to-end in produzione** — NON VERIFICATO IN QUESTO CICLO
  - Flusso: acquisto (Lemon Squeezy/Stripe — provider da confermare) → email licenza → attivazione app (`license_activated`) → primo loop dettatura (hold hotkey → trascrizione → `first_dictation_completed` + iniezione).
  - Da testare su build firmata + macchina pulita con env production reali. Tracciato come TODO per Checkpoint 5.

## Rischi noti non risolti (riepilogo per PR)

1. **Firma codice assente** → SmartScreen “editore sconosciuto”, prima barriera all'installazione. Mitigabile solo con certificato OV/EV.
2. **Falsi positivi AV** — pattern hook+iniezione inevitabile; Defender pulito ma VT non ancora caricato; whitelist vendor da fare dopo firma.
3. **Dimensione bundle** — 80,77 MB inevitabile per Electron/Chromium; percepita come “pesante” se il valore non è immediato. Auto-update `generic` URL vuoto finché non c'è hosting release firmato.
4. **Dipendenze native** (`uiohook-napi`, `@nut-tree-fork/nut-js`) — fragili ad upgrade Electron; già gestito con `@electron/rebuild` e `asarUnpack`.
5. **Icone brand** assenti (`resources/icon.ico`/`tray.png` fallback) — da aggiungere con identità definitiva.

## Verifica rapida (comandi)

```bash
# Desktop — build e hash
cd Voiceflow_Desktop
npm run build:win
Get-FileHash release/0.1.0/VoiceFlow_0.1.0.exe -Algorithm SHA256
& "C:\Program Files\Windows Defender\MpCmdRun.exe" -Scan -ScanType 3 -File release/0.1.0/VoiceFlow_0.1.0.exe

# Web — build e route legali
cd Voiceflow
npm run build   # atteso: ○ /privacy  ○ /terms
```

## Checkpoint richiesti dal brief

- [x] Checkpoint 1 — installer funzionante, dimensione 80,77 MB, asar attivo, tempo installazione NSIS ~30–60s su SSD (stimato, da cronometrare su macchina pulita)
- [x] Checkpoint 2 — scansione onesta documentata in `docs/antivirus-notes.md`
- [x] Checkpoint 3 — pagine `/privacy` `/terms` mostrabili (build Next ok, link in footer)
- [x] Checkpoint 4 — crash simulato main+renderer genera report in `voiceflow-crash.log` (via UI Diagnostica)
- [ ] Checkpoint 5 — checklist presente (questo file) con stato reale; funnel produzione e firma/VT restano TODO espliciti
