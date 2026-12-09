# Risorse app desktop

Asset per `electron-builder` e per l'icona tray, tutti ricavati dal logo originale.

- `voiceflow-logo.png` — logo originale VoiceFlow (1254×1254), sorgente di tutte le icone.
- `icon.png` — 512×512: electron-builder ne ricava l'`.ico` di eseguibile e installer NSIS.
- `tray.png` / `tray@2x.png` — 16×16 e 32×32 per l'area di notifica (Electron sceglie `@2x` sugli schermi ad alta densità). Copiati accanto all'app da `extraResources`.
- `voiceflow-dev.pfx` — **gitignored**, cert self-signed DEV per prove firma — vedi `docs/code-signing.md`. Mai committare pfx reale.

Per rigenerare le icone dopo un cambio di logo (dalla root del repo, `sharp` arriva con Next):

```bash
node -e "const s=require('sharp'),src='desktop/resources/voiceflow-logo.png';for(const [f,n] of [['icon.png',512],['tray.png',16],['tray@2x.png',32]])s(src).resize(n,n).png().toFile('desktop/resources/'+f)"
```
