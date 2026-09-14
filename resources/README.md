# Risorse app desktop

Asset per `electron-builder` e per l'icona tray.

- `tray.png` — icona tray 16x16 (3080→197 byte placeholder con teal/indigo, generata 14/09/2026 — da sostituire con identità definitiva).
- `icon.png` — sorgente 256x256 per `icon.ico` (stessa palette).
- `icon.ico` — icona applicazione/installer NSIS (41 KB, 32x32 placeholder, `electron-builder` la usa se presente; altrimenti fallback Electron). Rigenerare con multi-size (16,32,48,256) per produzione.
- `voiceflow-dev.pfx` — **gitignored**, cert self-signed DEV (thumb `EDC3460D6CE...B9C7D2C5`, scade 2028) per prove firma — vedi `docs/code-signing.md`. Mai committare pfx reale.

Nessuno di questi file è obbligatorio per far girare l'app in dev: sono richiesti per una build
di distribuzione "brandizzata". Placeholder attuali rimuovono il default Electron e verificano la pipeline icone.
