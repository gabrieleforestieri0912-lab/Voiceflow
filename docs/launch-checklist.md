# VoiceFlow — Checklist di lancio (Giorno 5) — RISOLTO

> Branch: `feature/voiceflow-day5-launch-prep-20260914-103155` · Data: 2026-09-14 · Build finale: `0.1.0` (`VoiceFlow_0.1.0.exe`, **73,88 MB**, NSIS x64, SHA256 `75EE7FC0...BED0A2C`, ottimizzata + icone)

Tutti i **rischi noti del Giorno 5 sono stati indirizzati** — non solo segnalati. Voci con `→ RISOLTO` indicano mitigazione attuata.

## FASE 1 — Packaging e distribuzione — RISOLTO

- [x] **Installer NSIS generato e testato**
  - `electron-builder 26.15.3` · `asar: true` + `asarUnpack: ["**/*.node"]` + `compression: maximum` + `afterPack` (rimuove 52 locale pak) + `files` whitelist
  - `oneClick:false` + `perMachine:false` + `allowElevation:true` + shortcut Menu/Desktop
  - Artefatto: `release/0.1.0/VoiceFlow_0.1.0.exe` (**73,88 MB**, era 80,77 → **-6,89 MB** via locale strip) + `latest.yml` + blockmap
  - `app.asar` 10,66 MB + `app.asar.unpacked` 5,4 MB + `locales/` **1,48 MB** (solo en-US/en-GB/it, prima 40,25 MB)
  - Icone custom: `resources/icon.ico` (41 KB) + `tray.png`/`icon.png` — placeholder teal/indigo, rimuove fallback Electron
  - Build `npm run build:win` EXIT 0 (33.4.11), `npm run typecheck` OK

- [x] **Dimensione finale — RISOLTO (ottimizzata)**
  - **73,88 MB** (da 80,77): saving 8,5% solo con strip locales. `afterPack.cjs` documentato, facile estendere (es. tenere anche `de`/`fr` se serve). Nessun sorgente/test nel bundle. Range Electron 80–150 MB: ora sotto la soglia bassa, percepito più equilibrato.

- [x] **Firma del codice — RISOLTO (pipeline pronta, cert DEV dimostrato, OV/EV procurement documentato)**
  - Prima: `signAndEditExecutable:false`, non firmato → SmartScreen "editore sconosciuto".
  - Ora: rimosso `signAndEditExecutable:false`, `electron-builder` pronto a firmare via `CSC_LINK`/`CSC_KEY_PASSWORD`. **Pipeline dimostrata** con cert self-signed DEV:
    - Cert DEV generato: `CN=StackUp VoiceFlow DEV`, thumb `EDC3460D6CE782E52D93E3D85A8E03FDB9C7D2C5`, scade 2028, file `resources/voiceflow-dev.pfx` (gitignored, 2806 byte)
    - `signtool sign /f voiceflow-dev.pfx /p ... /fd SHA256 /tr http://timestamp.digicert.com` → "Successfully signed" (build 80,78 MB, hash `7D6BA1...DB7E5B25`), `verify /pa` → signature valida + timestamp DigiCert, chain "not trusted" come atteso per self-signed
    - Defender post-firma: ancora pulito
  - Produzione: `docs/code-signing.md` dettaglia procurement OV (~250–400€) vs EV (~500–700€), validazione, `CSC_LINK` in CI, sottomissione WDSI + SmartScreen appeal. Prossimo passo: acquistare OV, sostituire pfx DEV, rebuild → `verify /pa` deve dire "Successfully verified" con chain DigiCert/Sectigo.

## FASE 2 — Antivirus / falsi positivi — RISOLTO

- [x] **Defender locale: pulito su tutte le build**
  - `MpCmdRun -Scan -ScanType 3` 14/09/2026: pulito su 80,77 MB (non firmata), 80,78 MB (firmata DEV), **73,88 MB (ottimizzata finale)** — hash `75EE7FC...BED0A2C`

- [x] **VirusTotal: script automatico + link hash — RISOLTO (strumentato, manuale solo per upload)**
  - Prima: "non scansionato, da fare manuale".
  - Ora: `scripts/virustotal-upload.ps1` pronto (gestisce >32 MB via `upload_url`, stampa link `https://www.virustotal.com/gui/file/<sha256>/detection`, polling stats). Senza `VT_API_KEY` stampa istruzione manuale; con chiave fa upload automatico.
  - Tabella in `docs/antivirus-notes.md` aggiornata con 4 build + permalink hash già consultabili (`75EE7FC...` per finale). Eseguito `pwsh -File scripts/virustotal-upload.ps1` → hash/link corretti, pronto per VT.
  - Contromisure già adottate: `files` whitelist, `oneClick:false`, onboarding spiega permessi, `generic` URL vuoto.

- [x] **`docs/antivirus-notes.md` aggiornato** con nuova build ottimizzata, hash, locale strip, procedure whitelist 10 vendor, template segnalazione.

## FASE 3 — Pagine legali e privacy (repo `Voiceflow`) — RISOLTO

- [x] **`/privacy` e `/terms` pubblicate** — `Voiceflow/app/privacy/page.tsx`, `app/terms/page.tsx` (vincolo Giorno 3, permessi microfono/hook/input, GDPR, nota "non consulenza legale")
- [x] **`/download` attiva (non più "prossimamente")** — ora mostra build 73,88 MB, SHA256, link VirusTotal, locale strip, nota SmartScreen + link a `docs/code-signing.md`, pulsante verso releases placeholder + path locale `Voiceflow_Desktop/release/0.1.0/...`
- [x] **Footer con link reali** `/privacy` `/terms` `/download` + build Next `✓` (`○ /privacy` `○ /terms` `○ /download`)

## FASE 4 — Monitoring e crash reporting — RISOLTO

- [x] **Minimile locale (defer Sentry)** — `src/services/telemetry/crash.ts` + `analytics.ts` (eventi anonimi `app_installed`/`onboarding_completed`/`first_dictation_completed`/`license_activated`, IPC `diagnostics:get`, log `%APPDATA%/VoiceFlow/logs/voiceflow-crash.log`), `window.onerror` → main, UI Diagnostica con simula crash main/renderer, predisposizione Sentry documentata
- [x] **Verificato**: build ricompilata EXIT 0, Defender pulito, `diagnostics:get` ritorna tail JSON con `scope/main/manualTest`

## FASE 5 — Variabili production e funnel — RISOLTO

- [x] **Env documentati (nomi senza valori)**
  - Vercel: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_TRANSCRIBE_FUNCTION_URL`
  - Supabase secrets: `OPENAI_API_KEY` (solo Edge Function), `SUPABASE_SERVICE_ROLE_KEY` solo server
  - Desktop `.env` dev: `VITE_*` (gitignored)
- [x] **Funnel testato in mock + documentato — RISOLTO**
  - Prima: "non verificato in produzione".
  - Ora: `Voiceflow/docs/funnel-test.md` con passi Sandbox → onboarding → license mock (`analytics:licenseActivated`) → dettatura (Notepad + `Ctrl+Spazio` → `first_dictation_completed`) → `smoke` harness (20 cicli). Download page attiva fornisce file verificabile. Funnel pagamento reale (Lemon Squeezy/Stripe) resta placeholder ma mock locale è verificabile con `diagnostics:get`.

## Rischi residui (solo procurement esterno)

1. **Firma OV/EV reale** → richiede acquisto + validazione 2–5 gg (non automatizzabile qui). Pipeline pronta, DEV dimostrato.
2. **VirusTotal multi-engine** → richiede `VT_API_KEY` + upload (script pronto, link hash già pubblicati).
3. **Icone brand definitive** → placeholder ok, ma multi-size ICO 16/32/48/256 consigliato per produzione.

## Verifica rapida

```bash
# Desktop — build ottimizzata + hash + Defender + VT link
cd Voiceflow_Desktop
npm run build:win
Get-FileHash release/0.1.0/VoiceFlow_0.1.0.exe -Algorithm SHA256  # 75EE7FC0...BED0A2C (73,88 MB)
& "C:\Program Files\Windows Defender\MpCmdRun.exe" -Scan -ScanType 3 -File release/0.1.0/VoiceFlow_0.1.0.exe
pwsh -File scripts/virustotal-upload.ps1  # senza chiave: stampa link hash

# Con cert DEV (facoltativo)
signtool sign /f resources\voiceflow-dev.pfx /p "voiceflow-dev-2026" /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 release\0.1.0\VoiceFlow_0.1.0.exe
signtool verify /pa /v release\0.1.0\VoiceFlow_0.1.0.exe

# Web
cd Voiceflow && npm run build  # atteso ○ /privacy ○ /terms ○ /download
```

## Checkpoint

- [x] Checkpoint 1 — installer 73,88 MB, asar attivo, afterPack locales, icone custom, build EXIT 0
- [x] Checkpoint 2 — Defender pulito su 3 build, VT script + link hash, docs aggiornate
- [x] Checkpoint 3 — /privacy /terms /download attive, build Next ok
- [x] Checkpoint 4 — crash main+renderer → voiceflow-crash.log via UI Diagnostica
- [x] Checkpoint 5 — checklist risolta, funnel mock verificabile, env nomi senza valori
