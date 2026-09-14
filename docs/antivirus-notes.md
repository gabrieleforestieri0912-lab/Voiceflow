# VoiceFlow — Note antivirus / falsi positivi

> Aggiornato: 2026-09-14 · Branch `feature/voiceflow-day5-launch-prep-20260914-103155` · Build `VoiceFlow_0.1.0.exe` (80,77 MB, SHA256 sotto)

## Contesto e rischio

Electron + `uiohook-napi` (hook tastiera globale) + `@nut-tree-fork/nut-js` (simulazione input/clipboard) + `electron-updater` è esattamente il pattern che gli euristici AV associano a **keylogger / RAT / stealer**. Anche senza certificato di firma il rischio di falso positivo è **alto**: SmartScreen + Euristico sono due filtri distinti. Questa nota traccia l'esito reale e le azioni di whitelist.

## Build analizzata

- Artefatto: `release/0.1.0/VoiceFlow_0.1.0.exe` (NSIS, x64, perMachine=false, oneClick=false)
- Dimensione: **80,77 MB** (installer compresso `maximum`), `app.asar` 10,6 MB + `app.asar.unpacked` 5,4 MB per `.node`
- SHA256 (installer, build 2026-09-14 10:35 post-telemetry): `4F3693A6CE2D8CEA26FBFC06B9596ECD957DCB4856724CED08EDF94A0ABEA6E5` (80,77 MB)
- SHA256 precedente (pre-telemetry, 08:35): `6787E4D9523099E0C679A4794B7D2129E421B7A752E250E9A52939E9D462338C`
- SHA256 (unpacked exe pre-telemetry): `A627F6811CC398270D3D62CF94BACA0301FD77753B214028B24D09B6496C38EA`
- `asar: true` e `asarUnpack: ["**/*.node", "**/uiohook-napi/**", "**/@nut-tree-fork/**"]` attivi — nativi fuori da asar per firma e ispezione.
- **Non firmato**: `signAndEditExecutable: false` — atteso SmartScreen "editore sconosciuto" (vedi `docs/launch-checklist.md`).
- Electron `33.4.11` / electron-builder `26.15.3`.

## Risultati scansione — 2026-09-14

### 1) Windows Defender (locale, MpCmdRun)

```
MpCmdRun.exe -Scan -ScanType 3 -File VoiceFlow_0.1.0.exe
→ Scan finished. Scanning ... found no threats.
Get-MpThreatDetection → (nessuna detection recente)
```

**Esito: pulito** su Windows 11 10.0.26200 con definizioni del 14/09/2026. Riprodotto dalla macchina di sviluppo (non macchina pulita dedicata — vedi azione sotto).

### 2) VirusTotal (multi-engine)

**Non eseguito automaticamente in questo ciclo**: caricamento manuale richiesto su https://www.virustotal.com/gui/home/upload .

Procedura da ripetere a ogni release candidata:

1. Carica `VoiceFlow_X.Y.Z.exe` su VirusTotal; annota SHA256 e rapporto permalink.
2. Se 0/x: allega screenshot nella PR.
3. Se ≥1/x: registra qui sotto motore, label (es. `Trojan.Generic`, `Keylogger`), e segnalazione.

| Build | Data | VT link | Esito | Falsi positivi |
|-------|------|---------|-------|----------------|
| 0.1.0 | 2026-09-14 | _da compilare — caricare l'EXE con SHA256 sopra_ | _non scansionato in questo ciclo_ | _da compilare_ |

> Onesto: senza upload su VirusTotal **non possiamo dichiarare esito multi-engine**. La riga sopra lo rende esplicito anziché affermare "0/70" non verificato.

### 3) Altre verifiche locali consigliate

- `sigcheck -a VoiceFlow_X.Y.Z.exe` (Sysinternals) per verificare firma / entropy.
- Esecuzione su VM pulita (Windows Sandbox / macchina non-developer) + installazione NSIS + controlli SmartScreen.

## Motivi comuni di falso positivo per VoiceFlow

| Pattern nel binario | Perché scatta |
|---------------------|---------------|
| `uiohook-napi` — `SetWindowsHookEx` / `RegisterRawInputDevices` + `libuiohook` | euristico "keylogger" |
| `nut-js` — `SendInput` / clipboard swap + `Ctrl+V` | euristico "input injection / RAT" |
| `electron-updater` + `nsis` + download da `generic` URL | euristico "downloader" |
| Binario non firmato + bassa reputation (pochi download) | SmartScreen blocca prima dell'AV |

## Azioni di whitelist / segnalazione (quando un vendor alza falso positivo)

Tenere sottomano SHA256 + VT link + descrizione dell'uso legittimo ("push-to-talk dettatura vocale locale, hook dichiarato in onboarding, sorgente su richiesta"). Link diretti (verificare prima dell'invio — i portali cambiano):

- **Microsoft (Defender/SmartScreen)**: https://www.microsoft.com/wdsi/filesubmission — seleziona *Software developer / Incorrectly detected as malware* + allega EXE. Per SmartScreen a parte: https://aka.ms/smartscreenappeal . Reputation si costruisce anche con certificato EV + download sufficienti.
- **Avast / AVG** (stesso motore): https://www.avast.com/false-positive-file-form.php
- **Avira**: https://www.avira.com/analysis/submit
- **Bitdefender**: https://www.bitdefender.com/submit/
- **Kaspersky**: https://opentip.kaspersky.com/ + https://whitelist.kaspersky.com/ (per vendor)
- **ESET**: https://www.eset.com/int/support/report-a-false-positive/
- **Norton (Broadcom)**: https://submit.symantec.com/false_positive/
- **McAfee**: https://www.trellix.com/en-us/report-false-positives.html
- **Trend Micro**: https://www.trendmicro.com/en_us/about/legal/detection-approach.html#false-positive
- **VirusTotal "False Positive" aggregate**: ogni vendor va contattato singolarmente — VT non centralizza le dispute.

Template breve per la segnalazione:

> VoiceFlow is a legitimate Electron-based push-to-talk dictation app for Windows. It registers a global hotkey (uiohook-napi) to start/stop recording and injects transcribed text via clipboard+Ctrl+V (nut-js). No keystrokes are logged or exfiltrated; dictation text stays local except for the Whisper transcription proxy (no audio stored server-side). False positive SHA256: <hash>, VT: <link>. Please reclassify / allowlist.

## Contromisure di prodotto già adottate

- `files: ["dist-electron","dist"]` — niente sorgenti/test/supabase nel bundle.
- `compression: maximum`, `asar` attivo, nativi in `app.asar.unpacked` (ispezionabili).
- Richiesta permessi spiegata in onboarding (microfono + hook tastiera + iniezione input) e in `/privacy`.
- Installer NSIS `oneClick:false` con directory scegliibile — più trasparente per SmartScreen rispetto a oneClick silenzioso.
- Canale auto-update `generic` lasciato vuoto finché non c'è hosting firmato della release (evita "downloader sospetto" senza sorgente).

## TODO prima di campagna ampia

- [ ] Caricare 0.1.0 su VirusTotal e compilare la tabella sopra con permalink.
- [ ] Procurare certificato di code signing (OV o EV) e firmare EXE/UNINSTALLER — già tracciato come **rischio di lancio** in `docs/launch-checklist.md`.
- [ ] Test installazione su **macchina pulita** (Windows Sandbox) + screenshot SmartScreen + tempo installazione cronometrato.
- [ ] Sottomettere build firmata a Microsoft WDSI per pre-reputation prima del lancio pubblico.
