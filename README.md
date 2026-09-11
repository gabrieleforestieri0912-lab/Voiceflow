# VoiceFlow — App desktop

Dettatura vocale **push-to-talk per Windows**. Selezioni un campo di testo in qualsiasi app
(Slack, Gmail, Cursor, Word…), tieni premuta una hotkey globale, parli, rilasci: il testo
trascritto viene incollato dove si trova il cursore. Zero copia-incolla manuale.

Stack: **Electron + TypeScript** (`electron-vite` via `vite-plugin-electron`), orchestrato con Vite.

> Il nome `VoiceFlow` è **di lavoro**: la decisione di branding finale è rimandata.
> Scope, feature MVP e decisioni aperte: [`docs/scope.md`](docs/scope.md).
> Riepilogo del Giorno 1: [`docs/day1-summary.md`](docs/day1-summary.md).

> Questo repo contiene **solo l'app desktop**. Il sito web (landing, download, licenza) è un
> progetto separato: <https://voiceflow-flax.vercel.app>

## Requisiti

- **Windows 10/11 64-bit**
- Node.js 20+ (testato con Node 25) e npm
- Microfono + connessione internet (la trascrizione è cloud)

## Avvio rapido

```bash
npm install
cp .env.example .env      # poi riempi i valori (vedi sotto)
npm run dev               # avvia in dev con hot-reload (main/preload/renderer)
```

Uso: tieni premuto `Ctrl+Spazio`, parla, rilascia. L'app resta nel **system tray** (menu: Apri
Impostazioni / Pausa-Riprendi / Esci) e non mostra una finestra principale se non la apri dal tray.

Altri comandi:

```bash
npm run typecheck    # tsc --noEmit
npm run smoke        # harness di verifica del loop (vedi sotto)
npm run build:win    # build NSIS su Windows (electron-builder)
```

## Configurazione (`.env`)

Copia `.env.example` in `.env` (è gitignored) e imposta:

| Variabile | A cosa serve |
|-----------|--------------|
| `VITE_SUPABASE_URL` | URL del progetto Supabase dedicato a VoiceFlow |
| `VITE_SUPABASE_ANON_KEY` | anon key (pubblica: serve a chiamare la Edge Function) |
| `VITE_TRANSCRIBE_FUNCTION_URL` | URL diretto della Edge Function `transcribe` (in alternativa si ricava da `VITE_SUPABASE_URL`) |

**Mai** mettere `OPENAI_API_KEY` qui o nel bundle distribuito: la chiave vive solo come secret
server-side della Edge Function.

## Struttura

```
.
├── src/
│   ├── main/            # processo main: tray, uiohook (hotkey), overlay, lifecycle, IPC
│   ├── preload/         # contextBridge con canali IPC in whitelist
│   ├── renderer/        # UI: finestra impostazioni + overlay registrazione
│   └── services/
│       ├── audio/           # getUserMedia + MediaRecorder
│       ├── transcription/   # client → Supabase Edge Function
│       ├── input-injection/ # clipboard swap + Ctrl+V (nut-js)
│       └── storage/         # electron-store (JSON) → fallback memoria
├── test/                # harness di verifica (Electron reale)
├── supabase/            # Edge Function `transcribe` (proxy Whisper, tiene la API key)
└── docs/                # scope e riepilogo della giornata
```

## Trascrizione — Edge Function `transcribe`

La chiave OpenAI vive solo server-side. Vedi [`supabase/README.md`](supabase/README.md):

```bash
supabase link --project-ref <project-ref>
supabase secrets set OPENAI_API_KEY=sk-...
supabase functions deploy transcribe
```

Il client invia `multipart/form-data` con `audio` (+ `language` opzionale) e riceve `{ text }`.

## Verifica del loop

```bash
npm run smoke
```

Tre harness che girano sotto **Electron reale** (nessun mock del processo main):

| Harness | Copre |
|---------|-------|
| `smoke:preload` | il preload reale carica davvero (ESM + `sandbox: true`) ed espone `window.voiceflow` |
| `smoke:main` | storage reale; hotkey nativa `uiohook-napi` pilotata con **tasti sintetizzati** (key-down/up distinti, auto-repeat non ri-triggera, `stop()` disattiva); iniezione reale `clipboard` + **`Ctrl+V` reale** in un campo focalizzato, con ripristino clipboard |
| `smoke:renderer` | il bundle renderer reale con microfono/`MediaRecorder`/IPC mockati e un server `/transcribe` locale: hold, **tap rapido (race)**, 20 cicli senza stream orfani, permesso negato |

Non è automatizzabile in CI: voce vera e incolla in app terze reali (Slack/browser/editor). Con
`npm run dev`, tieni premuto `Ctrl+Spazio`, parla e verifica l'incolla.

## Sicurezza Electron

`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; comunicazione main↔renderer solo
via `contextBridge` con **canali IPC in whitelist**; nessuna API Node esposta al renderer.

## Limitazioni e rischi noti

- **Hook globale** (`uiohook-napi`): può essere bloccato da antivirus/EDR. Fallback: toggle
  Pausa/Riprendi dal tray.
- **Iniezione**: clipboard swap + `Ctrl+V` non funziona in terminali/campi protetti → il testo resta
  in clipboard e va incollato a mano.
- **Hotkey di default `Ctrl+Spazio`**: in alcune app (es. VS Code "Trigger Suggest") la combo fa
  altro, perché l'hook non consuma il tasto. Riassegnazione configurabile in Fase 2.
- **Moduli nativi**: `better-sqlite3` è stato **rimosso** perché faceva abortire Electron all'avvio
  (l'app non partiva) — vedi `docs/scope.md` §4.6; lo storage ora è `electron-store` (puro JS).

Dettagli completi in `docs/scope.md` §8.
