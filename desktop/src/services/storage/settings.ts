/**
 * Storage impostazioni utente.
 *
 * Strategia v0: `electron-store` (JSON, ESM-only, puro JS) come backend primario,
 * con fallback in memoria volatile se non disponibile.
 *
 * Perché non `better-sqlite3` (come da docs/scope.md §4.6): il suo binario nativo
 * NON è compatibile con l'ABI di Electron e `new Database()` fa ABORTIRE il processo
 * (non è un'eccezione catturabile). Poiché initStorage gira all'avvio, con quel modulo
 * installato l'app non partiva affatto. Per v0 le impostazioni sono preferenze leggere:
 * SQLite non serve. Verrà reintrodotto in Fase 2 (storico/meeting) con un vero
 * `electron-rebuild` e una probe in subprocess per non poter più uccidere l'app.
 *
 * Nota ESM: il main è ESM (`"type": "module"`) ed electron-store è ESM-only,
 * quindi va caricato con `import()` dinamico.
 */

import { app } from "electron";
import type { ModeId } from "../modes";

export type AppSettings = {
  hotkey: string;
  hotkeyMode: "hold" | "toggle"; // tieni premuto, oppure premi per avviare e di nuovo per fermare
  audioDeviceId: string | null;
  autoLaunch: boolean;
  launchMinimized: boolean;
  language: string; // "auto" | "it" | "en"
  mode: ModeId; // modalità di scrittura applicata prima di incollare
  supabaseUrl: string | null;
  transcribeFunctionUrl: string | null;
  onboarding_completed: boolean;
  onboarding_completed_at: string | null;
  // Auto-update (Giorno 6): on/off del check periodico + snooze "Più tardi".
  autoUpdate: boolean;
  updateSnoozedUntil: string | null;
  // Parole da riconoscere; con `replace` diventano una sostituzione (es. "vf" → "VoiceFlow").
  vocabulary: { term: string; replace?: string }[];
  // Storico locale delle dettature (solo su questo PC, ultime 100).
  history: { text: string; at: string }[];
  saveHistory: boolean;
  sounds: boolean; // suono breve a inizio/fine dettatura
  model: TranscribeModel;
  // Riunioni trascritte (solo su questo PC, ultime 50).
  meetings: { at: string; durationSec: number; text: string }[];
};

export const TRANSCRIBE_MODELS = ["whisper-1", "gpt-4o-mini-transcribe", "gpt-4o-transcribe"] as const;
export type TranscribeModel = (typeof TRANSCRIBE_MODELS)[number];

const DEFAULTS: AppSettings = {
  hotkey: "Ctrl+Space",
  hotkeyMode: "hold",
  audioDeviceId: null,
  autoLaunch: false,
  launchMinimized: false,
  language: "auto",
  mode: "pulito",
  supabaseUrl: null,
  transcribeFunctionUrl: null,
  onboarding_completed: false,
  onboarding_completed_at: null,
  autoUpdate: true,
  updateSnoozedUntil: null,
  vocabulary: [],
  history: [],
  saveHistory: true,
  sounds: true,
  model: "whisper-1",
  meetings: [],
};

type StoreLike = {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
  store: Record<string, unknown>;
};

let store: StoreLike | null = null;
let backend: "electron-store" | "memory" | "none" = "none";

export async function initStorage(): Promise<void> {
  // Backend primario: electron-store (puro JS, nessun modulo nativo).
  try {
    const mod = (await import("electron-store")) as unknown as {
      default: new (opts: unknown) => StoreLike;
    };
    const Store = mod.default;
    const userData = app.getPath("userData");
    const s = new Store({
      name: "voiceflow",
      cwd: userData,
      defaults: DEFAULTS as unknown as Record<string, unknown>,
    });
    store = s;
    backend = "electron-store";
    console.log("[voiceflow] storage: electron-store attivo in", userData);
    return;
  } catch (e) {
    console.warn("[voiceflow] storage: electron-store non disponibile, uso memoria volatile:", e);
    const mem: Record<string, unknown> = { ...DEFAULTS };
    store = {
      get: (k: string) => mem[k],
      set: (k: string, v: unknown) => {
        mem[k] = v;
      },
      get store() {
        return mem;
      },
    };
    backend = "memory";
  }
}

export function getSettings(): AppSettings {
  if (!store) return { ...DEFAULTS };
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(DEFAULTS)) {
    const v = store.get(k);
    out[k] = v !== undefined ? v : (DEFAULTS as Record<string, unknown>)[k];
  }
  return out as AppSettings;
}

export function setSetting<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
  if (!store) return;
  store.set(key, value);
}

export function getStorageBackend(): "electron-store" | "memory" | "none" {
  return backend;
}

// Compat alias — vecchio nome usato in alcuni branch
export function isUsingBetterSqlite(): boolean {
  return false;
}
