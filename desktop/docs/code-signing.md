# VoiceFlow — Code signing (Windows)

> Aggiornato: 2026-09-14 · v0.1.0 · Branch `feature/voiceflow-day5-launch-prep-20260914-103155`

## Stato attuale

- **Build 0.1.0 (14/09 10:35) non firmata** → SmartScreen "editore sconosciuto" — rischio #1 in `docs/launch-checklist.md`.
- **Pipeline di firma pronta**: `electron-builder` legge automaticamente `CSC_LINK` + `CSC_KEY_PASSWORD` (vedi sotto). Certificato DEV self-signed già usato per provare lo strumento.
- **Verifica firma**: `signtool verify /pa` sul build self-signed del 14/09 10:45 è **valida ma non trusted** (normale per self-signed) e timestampata DigiCert.

## Perché serve un certificato reale

Senza firma OV/EV:
- SmartScreen blocca l'installer finché la reputation non è costruita (pochi download = blocco più lungo).
- Alcuni AV alzano euristico più alto su binari non firmati.
- `electron-updater` con `verifyUpdateCodeSignature` non può verificare update firmati.

Con firma OV (~250–400€/anno, Sectigo/DigiCert, validazione azienda 2–5 giorni) o EV (~500–700€/anno, token HSM, reputation SmartScreen immediata):
- SmartScreen mostra editore "StackUp" verificato.
- Reputation si costruisce più rapidamente.
- Possibile sottomissione a Microsoft WDSI + appeal SmartScreen.

## Opzioni certificato

| Tipo | Costo | Validazione | Reputation SmartScreen | Token |
|------|-------|-------------|------------------------|-------|
| OV (Organization Validation) | 250–400€/anno | Azienda + dominio, 2–5 gg | Costruita con download/volume | File PFX |
| EV (Extended Validation) | 500–700€/anno | Più stringente, 5–10 gg | Immediata (Microsoft la trusta) | HSM fisico/USB o Azure Key Vault |

Per lancio iniziale: **OV è sufficiente** se accompagnato da sottomissione WDSI e campagna download leggera. EV solo se il budget lo permette e serve reputation day-1.

## Come procurarlo (passi)

1. Scegli CA: Sectigo, DigiCert, SSL.com, GlobalSign.
2. Acquista OV Code Signing → invia documenti azienda (visura camerale, DUNS, dominio).
3. Validazione: la CA chiama il numero pubblico, verifica identità.
4. Ricevi `certificate.pfx` + password (o token HSM per EV). Conserva in vault, mai in repo.
5. Per EV con HSM: configura `CSC_LINK` come path al token o usa `AzureSignTool` / `jsign`.

## Pipeline locale / CI — già pronta

`electron-builder` firma automaticamente se trova env vars (nessuna modifica a `electron-builder.json` necessaria oltre a rimuovere `signAndEditExecutable:false` — già fatto in questo branch).

### Locale (test con cert DEV self-signed — NON per produzione)

```powershell
# 1. Genera cert DEV (già fatto, thumb EDC3460D6CE782E52D93E3D85A8E03FDB9C7D2C5, file resources/voiceflow-dev.pfx — gitignored)
#    New-SelfSignedCertificate -Type CodeSigningCert -Subject "CN=StackUp VoiceFlow DEV, O=StackUp, C=IT" ...

# 2. Firma build esistente
$signtool = "C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe"
& $signtool sign /f resources\voiceflow-dev.pfx /p "voiceflow-dev-2026" /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 release\0.1.0\VoiceFlow_0.1.0.exe

# 3. Verifica
& $signtool verify /pa /v release\0.1.0\VoiceFlow_0.1.0.exe
# Atteso: "Successfully signed" ma "not trusted by the trust provider" (normale per self-signed, timestamp DigiCert ok)

# 4. Build con auto-firma (alternativa: lascia fare a electron-builder)
$env:CSC_LINK="C:\Users\Utente\Documents\Vertex\Voiceflow_Desktop\resources\voiceflow-dev.pfx"
$env:CSC_KEY_PASSWORD="voiceflow-dev-2026"
npm run build:win
```

### CI / Produzione (cert reale)

```powershell
# GitHub Actions / Vercel non applicabile — build Windows va su runner self-hosted o Azure
$env:CSC_LINK="C:\certs\voiceflow-ov-2026.pfx"   # path fuori repo, o base64 in secret
$env:CSC_KEY_PASSWORD="${{ secrets.CSC_KEY_PASSWORD }}"
# opzionale: $env:CSC_LINK = base64 del pfx decodificato a runtime
npm run build:win
# electron-builder firma EXE + uninstaller + verifica timestamp
```

Per EV con HSM: vedi `electron-builder` docs `CSC_LINK` + `CSC_KEY_PASSWORD` + `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD`, o usa `AzureSignTool`.

## Verifica post-firma (produzione)

```powershell
# 1. Firma valida e trusted (con cert reale)
signtool verify /pa /v VoiceFlow_0.1.0.exe
# Atteso: "Successfully verified" senza errori, catena fino a DigiCert/Sectigo Root

# 2. Hash non cambia dopo timestamp
Get-FileHash VoiceFlow_0.1.0.exe -Algorithm SHA256

# 3. Defender ancora pulito
& "C:\Program Files\Windows Defender\MpCmdRun.exe" -Scan -ScanType 3 -File VoiceFlow_0.1.0.exe

# 4. Sigcheck (Sysinternals)
sigcheck -a -h VoiceFlow_0.1.0.exe
```

## Sottomissioni dopo firma reale

- **Microsoft WDSI**: https://www.microsoft.com/wdsi/filesubmission → "Software developer" / "Incorrectly detected" + allega EXE firmato → riduce falsi positivi Defender/SmartScreen.
- **SmartScreen appeal**: https://aka.ms/smartscreenappeal → richiede EXE firmato + descrizione.
- Entrambe vanno fatte **subito dopo la prima build firmata**, prima della campagna.

## File in repo

- `resources/voiceflow-dev.pfx` — **gitignored**, solo per prove locali, thumb `EDC3460D6CE782E52D93E3D85A8E03FDB9C7D2C5`, scade 2028-09-14. Non usare per release pubblica.
- `resources/README.md` — documenta icona/tray, ora include nota cert.

## TODO

- [ ] Acquistare OV (o EV) e sostituire pfx DEV con quello reale (fuori repo, path via `CSC_LINK`)
- [ ] Build firmata → `signtool verify /pa` deve dire "Successfully verified" (catena trusted)
- [ ] Sottomettere a WDSI + SmartScreen appeal e annotare esito in `docs/antivirus-notes.md`
