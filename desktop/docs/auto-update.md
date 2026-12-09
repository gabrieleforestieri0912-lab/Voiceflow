# Auto-update (Giorno 6 — Fase 3)

## Libreria e provider

- **`electron-updater` 6.x**: scelta consolidata per lo stack (electron-builder + NSIS già in uso dal Giorno 5), genera e legge `latest.yml` senza infrastruttura aggiuntiva.
- **Provider: GitHub Releases** (`electron-builder.json`):

  ```json
  "publish": { "provider": "github", "owner": "gabrieleforestieri0912-lab", "repo": "Voiceflow", "releaseType": "release" }
  ```

  È lo stesso feed che alimenta `/api/latest` sul sito: così la landing non può dire "v0.1.1" mentre l'updater cerca "0.1.0".
- **Override per QA / hosting proprio**: `VOICEFLOW_UPDATE_URL=http://host/feed` fa puntare l'updater a un feed `generic` (una cartella con `latest.yml` + installer). Usato dall'harness di test; è anche la strada pronta se in futuro si vuole spostare gli aggiornamenti su storage proprio, senza toccare il codice.

## Comportamento

| Requisito | Implementazione |
|---|---|
| Controllo silenzioso, non invasivo | all'avvio dopo 20 s (`VOICEFLOW_UPDATE_FIRST_CHECK_MS` per la QA) e ogni 6 h (`VOICEFLOW_UPDATE_INTERVAL_MS`); nessun popup |
| Download in background | `autoDownload = true`; nessuna interruzione dell'utente |
| Notifica discreta quando è pronto | notifica Windows **senza pulsanti** (Electron non supporta le azioni su Windows): il click apre le impostazioni, dove ci sono "Riavvia e aggiorna" e "Più tardi" |
| Rimandare | "Più tardi" = snooze 24 h (`updateSnoozedUntil`) + voce nel tray; l'update resta scaricato e si applica al prossimo riavvio |
| Mai durante una dettatura | `restartToUpdate()` consulta `isDictating()` (stato hotkey del main) e rimanda; `autoInstallOnAppQuit` agisce solo all'uscita |
| Superficie utente | sezione **Aggiornamenti** nelle impostazioni (stato, percentuale, ultimo controllo, toggle auto) + tray ("Controlla aggiornamenti", "Riavvia per aggiornare a vX") |
| Spegnere il controllo | `settings.autoUpdate = false` → nessun check automatico ("Controlla ora" resta disponibile) |

Stati esposti al renderer: `disabled · idle · checking · available · downloading · ready · up-to-date · error`.

## File coinvolti

```
src/main/updater.ts            # logica: init, check, download, restart, snooze, stop
src/main/index.ts              # wiring IPC + tray + broadcast "update:status"
src/main/tray.ts               # voci di menu legate allo stato update
src/preload/index.ts           # canali in whitelist: update:getStatus|info|check|restartNow|snooze, "update:status"
src/renderer/UpdateSection.tsx # UI nelle impostazioni
src/services/storage/settings.ts # autoUpdate, updateSnoozedUntil
electron-builder.json          # provider github
scripts/update-e2e.mjs         # harness di verifica
```

## Verifica del ciclo (harness)

```bash
# 1. baseline: build packaged 0.1.0 (dir = niente NSIS, più veloce)
npx vite build && npx electron-builder --dir --win --x64 -c.directories.output=release-qa/0.1.0

# 2. release fittizia 0.1.1 (con una modifica visibile: la riga "Ultimo controllo" nelle impostazioni)
npm version 0.1.1 --no-git-tag-version
npx vite build && npx electron-builder --win --x64 -c.directories.output=release-qa/0.1.1
npm version 0.1.0 --no-git-tag-version

# 3. ciclo: serve il feed su localhost e lancia la baseline
npm run test:update-e2e -- \
  --feed release-qa/0.1.1 \
  --app release-qa/0.1.0/win-unpacked/VoiceFlow.exe \
  --expect 0.1.1
```

Cosa fa l'harness: avvia un server HTTP statico sulla cartella del feed, scrive (solo per build `--dir`) un `app-update.yml` di QA, lancia l'app con `--user-data-dir` temporaneo e `VOICEFLOW_UPDATE_URL` → feed locale, e legge gli stati da un log su file (`VOICEFLOW_UPDATE_E2E_LOG`, perché su Windows un'app GUI non ha stdout affidabile). `--auto-restart` esegue anche `quitAndInstall` (attenzione: installa davvero sul sistema).

**Esito su questa macchina (16/09/2026):**

- ✅ `idle → checking → available → downloading → ready` in ~4,5 s, due volte: con build packaged e con l'app installata da NSIS.
- ✅ Integrità verificata: lo SHA-512 del pacchetto in `%LOCALAPPDATA%\voiceflow-desktop-updater\pending\VoiceFlow_0.1.1.exe` coincide con `latest.yml` (electron-updater lo verifica da solo prima di dichiarare `ready`). L'installer viene poi copiato come `installer.exe` nella cache, cioè la catena di staging funziona.
- ✅ **Apply verificato (09/12/2026)** dopo il passaggio a NSIS `oneClick: true` (installazione per utente in `%LOCALAPPDATA%\Programs\voiceflow-desktop`, senza scelta della cartella): 0.1.0 installata → l'app scarica la 0.1.1 → `quitAndInstall(true, true)` → installer `--updated /S --force-run` → registro e `VoiceFlow.exe` passano a 0.1.1 e l'app riparte da sola. Ciclo automatico in ~36 s con:

  ```bash
  npm run test:update-e2e -- --feed release/0.1.1 --app "$LOCALAPPDATA/Programs/voiceflow-desktop/VoiceFlow.exe" --expect 0.1.1 --auto-restart
  ```

  Il vecchio fallimento aveva due cause: l'installer assistito (`oneClick: false`) non si installava con `/S`, e l'harness terminava appena vedeva `ready`, chiudendo l'app prima che lanciasse l'installer. Ora l'app è avviata `detached` e l'harness aspetta che l'eseguibile installato abbia la versione attesa. Attenzione: `installer.exe` nella cache dell'updater è la copia dell'installer **corrente** (serve per i download differenziali), non l'aggiornamento: quello è in `pending\`.

**Ancora aperto:** prova da una release davvero pubblicata su GitHub Releases (con `latest.yml` caricato) e build firmata.

## Note di sicurezza

- `verifyUpdateCodeSignature: false` in `electron-builder.json`: necessario finché le build non sono firmate, **da riattivare quando il certificato OV/EV sarà attivo** — altrimenti un feed compromesso potrebbe distribuire un installer non firmato.
- L'update va sempre pubblicato sullo stesso repo GitHub del feed usato dall'updater; `GH_TOKEN` serve solo in fase di publish, non è mai nel bundle.
