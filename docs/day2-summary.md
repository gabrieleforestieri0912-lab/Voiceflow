# VoiceFlow — Riepilogo Giorno 2 (Onboarding Primo Avvio)

> Branch: `feature/voiceflow-day2-onboarding-20260912-124309`
> Data: 2026-09-12
> Regola: nessun push su `main`, PR non mergiata, checkpoint tra fasi.

> **Nota repo:** dopo la separazione (`Web/voiceflow/app-desktop` → `Desktop/voiceflow`) il desktop è **repo autonomo** (root = questa cartella).
> Dove sotto si leggeva `app-desktop/…`, ora il percorso è relativo alla root (`src/…`, `supabase/…`).

---

## 1. Cosa è stato fatto

### Fase 1 — Rilevamento primo avvio e permessi di sistema

- Storage: `src/services/storage/settings.ts` esteso con `onboarding_completed: boolean` + `onboarding_completed_at: string|null`
  (backend `electron-store`, fallback memoria — `better-sqlite3` resta rimosso per l'abort Electron).
  Primo avvio = nessuna config salvata → `onboarding_completed == false` (default). Al completamento tutorial, flag salvato.
- Finestra onboarding dedicata (`src/main/onboarding.ts`): `BrowserWindow` separata dalla main settings e dall'overlay di registrazione.
  Dimensioni 720×620, centrata, `autoHideMenuBar`, `backgroundColor #09090b`, `close → hide` (non quit) così l'utente può sempre rifare il tutorial dal tray.
- Permessi microfono:
  - Check reale via `getUserMedia` nel renderer (`src/services/permissions.ts` → `checkMicrophonePermission()`), che distingue:
    `granted` / `denied` (NotAllowedError) / `not-found` (NotFoundError) / `NotReadableError` (device occupato) / `unknown`.
  - Se negato a livello sistema Windows (Impostazioni privacy disabilitate per le app desktop), `getUserMedia` fallisce con `NotAllowedError`
    e la UI spiega il percorso esatto + pulsante **“Apri Impostazioni microfono di Windows”** che apre `ms-settings:privacy-microphone`
    via `shell.openExternal` (fallback `exec start`). Session permission handlers lato main sempre permissivi (`media → true`) così la barriera reale resta Windows.
  - Se permesso negato, app resta utilizzabile; badge “Richiesta azione” + banner “Puoi proseguire — funzioni non bloccate restano disponibili”.
- Hook tastiera globale (`uiohook-napi`):
  - `testHook()` in `src/main/hotkey.ts` diagnostica caricamento modulo nativo, `hook.start()` e stato `active`; messaggi specifici per antivirus/EDR (Defender for Endpoint, CrowdStrike, SentinelOne) e istruzioni whitelist.
  - IPC `permissions:checkHook` esposto al renderer; onboarding step permessi mostra OK/Bloccata e diagnosi.
  - Se hook fallisce, nessun crash: `registerHotkey` ritorna `false`, l'app resta in tray e “Rifai tutorial” riprova.

### Fase 2 — Tutorial interattivo (max 3 schermate)

- `src/renderer/Onboarding.tsx` — 3 step + schermata successo:
  1. **Concetto + permessi**: spiega push-to-talk, mostra stato mic/hook con retry indipendenti e CTA “Apri Impostazioni Windows”.
  2. **Prova guidata reale** (vero loop, non simulazione): l'utente apre Blocco Note, preme `Ctrl+Spazio` tenendo premuto, parla, rilascia.
     Il componente usa `createCapture` + `transcribeAudio` + `input:injectText` e inietta davvero il testo nell'app attiva.
     Errori distinti in 3 diagnosi: `mic` / `transcription` (rete/API) / `injection` (focus perso).
  3. **Conferma hotkey + autoLaunch**: input hotkey + toggle “Avvia all'accesso a Windows” (`app.setLoginItemSettings`).
  Al “Finito”, salva `onboarding_completed = true` + `onboarding_completed_at = ISO`, mostra ✓ “Tutto pronto!” e minimizza in tray.

- Routing renderer: `src/renderer/main.tsx` gestisce hash `#onboarding` / `#overlay` / default (App).
- Impostazioni: `src/renderer/App.tsx` mantiene il fix “Session race” (tap rapido non resta appeso) dal branch Desktop e aggiunge bottone “Rifai tutorial” + banner `onboarding_completed`.

### Fase 3 — Prima esperienza post-onboarding

- Dopo tutorial: `onboarding:minimizeToTray` nasconde onboarding + main, mostra **notifica Windows nativa** via `new Notification()` (Electron):
  titolo “VoiceFlow è pronto”, body “Premi [hotkey] per iniziare…”, click sulla notifica riapre le impostazioni.
- Tray: menu aggiornato — **Impostazioni…**, **Rifai tutorial**, **Pausa/Riprendi dettatura**, versione, **Esci**.
- Persistenza riavvio Windows: `autoLaunch` salvato in storage e applicato a `app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true })` ogni avvio.
- Overlay/main preservano `backgroundThrottling: false` (fix Desktop per evitare throttling MediaRecorder quando la finestra è nascosta).

---

## 2. Verifiche

- `npx tsc --noEmit` → OK (in `Desktop/voiceflow`; `npm run build` → OK + NSIS).
- IPC whitelist (`src/preload/index.ts`) aggiornata: `permissions:*`, `onboarding:*`, `onboarding:reset-ui`.
- Crash safety: tutti i `getUserMedia`/`hook.start()`/`transcription`/`injectText` in try/catch; `close → hide` tranne `before-quit`.

## 3. Come testare — Checkpoint 1

```bash
npm run dev   # da Desktop/voiceflow
```

**Concesso:** cancella `%APPDATA%/VoiceFlow/config.json` → step 1 badge verdi. **Negato:** disabilita “Consenti alle app desktop di accedere al microfono” in `ms-settings:privacy-microphone` → step 1 “Richiesta azione” + pulsante apre settings → Continua resta abilitato → no crash.

## 4. Come testare — Checkpoint 2

Step 2: Blocco Note aperto, tieni `Ctrl+Spazio`, parla 2–3s, rilascia → overlay rosso poi giallo poi “Fatto!” + testo nel Blocco Note. Errori: mic / trascrizione / iniezione con diagnosi diversa, mai crash.

## 5. Come testare — Checkpoint 3

Dopo “Finito”, toast “VoiceFlow è pronto — premi Ctrl+Spazio per iniziare”. Menu tray minimo. Auto-launch verificabile con riavvio Windows.

---

## 6. Unificazione con Web/voiceflow

Il branch `feature/voiceflow-day2-onboarding-*` esisteva in `Web/voiceflow/app-desktop/`. Questo branch porta **lo stesso onboarding** in `Desktop/voiceflow` (repo canonico dopo la separazione) preservando i fix Desktop:
  - `electron-store`-only (no better-sqlite3, evita abort Electron),
  - `backgroundThrottling: false` su main + overlay,
  - `App.tsx` con pattern `Session` (race tap rapido),
  - `inject.ts` con guard `keyboard.config` + `60ms` delay clipboard,
  - smoke harness in `test/`.

`Web/voiceflow` resta solo sito web (`app-web`) dopo la pulizia di `app-desktop/` + `supabase/` duplicati.

## 7. File toccati / nuovi (Desktop)

- `src/services/storage/settings.ts` — flag onboarding (compat `electron-store`-only)
- `src/services/permissions.ts` — nuovo
- `src/main/hotkey.ts` — `getLastHookError` + `testHook()`
- `src/main/onboarding.ts` — nuovo
- `src/main/tray.ts` — Rifai tutorial
- `src/main/index.ts` — ipc onboarding + notification + primo avvio
- `src/preload/index.ts` — whitelist onboarding
- `src/renderer/Onboarding.tsx` — nuovo
- `src/renderer/main.tsx` — routing `#onboarding`
- `src/renderer/App.tsx` — Session fix + Rifai tutorial banner

## 8. Checkpoint richiesti

- **Checkpoint 1 — STOP.** Permesso concesso vs negato, no crash.
- **Checkpoint 2 — STOP.** Tutorial end-to-end (loop vero).
- **Checkpoint 3 — STOP.** Notifica + tray minimo + sopravvivenza a riavvio.
