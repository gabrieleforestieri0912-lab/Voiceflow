/**
 * Auto-update — Giorno 6, Fase 3.
 *
 * Libreria: `electron-updater` (standard di fatto, si integra direttamente con
 * electron-builder del Giorno 5 e genera/legge `latest.yml`).
 *
 * Sorgente: **GitHub Releases** (provider nativo, gratuito, zero infrastruttura).
 * `VOICEFLOW_UPDATE_URL` permette di puntare a un feed `generic` alternativo
 * (hosting proprio o QA locale) senza ricompilare.
 *
 * Regole di prodotto:
 *  1. Controllo silenzioso: all'avvio (dopo un ritardo) + ogni 6 ore. Nessun popup.
 *  2. Download in background, senza interrompere nulla.
 *  3. Notifica discreta solo quando l'update è pronto; l'utente può rimandare
 *     ("Più tardi" = snooze, e in ogni caso si applica al prossimo riavvio).
 *  4. Mai un riavvio/installazione mentre l'utente sta dettando: `isDictating()`
 *     viene consultato prima di `quitAndInstall()`.
 */

import { app, Notification } from "electron";
import fs from "node:fs";
import { getSettings, setSetting } from "../services/storage/settings.js";

export type UpdateState =
  | "disabled"
  | "idle"
  | "checking"
  | "available"
  | "downloading"
  | "ready"
  | "up-to-date"
  | "error";

export type UpdateStatus = {
  state: UpdateState;
  currentVersion: string;
  /** Versione scaricata e pronta da installare (se state === "ready"). */
  pendingVersion?: string;
  /** Percentuale download 0-100 durante "downloading". */
  percent?: number;
  message?: string;
  lastCheckedAt?: string;
  snoozedUntil?: string | null;
  /** true se il check automatico è disattivato dalle impostazioni. */
  autoCheck?: boolean;
};

type AutoUpdaterLike = {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  forceDevUpdateConfig: boolean;
  logger: unknown;
  setFeedURL: (opts: { provider: "generic"; url: string }) => void;
  checkForUpdates: () => Promise<{ updateInfo?: { version?: string } } | null>;
  quitAndInstall: (isSilent?: boolean, isForceRunAfter?: boolean) => void;
  on: (event: string, listener: (...args: never[]) => void) => void;
};

const CHECK_INTERVAL_MS = Number(process.env.VOICEFLOW_UPDATE_INTERVAL_MS ?? "") || 6 * 60 * 60 * 1000; // ogni 6 ore
// 20s dopo l'avvio: non compete con hotkey/onboarding. Override per QA/CI.
const FIRST_CHECK_DELAY_MS = Number(process.env.VOICEFLOW_UPDATE_FIRST_CHECK_MS ?? "") || 20 * 1000;
const SNOOZE_MS = 24 * 60 * 60 * 1000; // "Più tardi" = 24h di silenzio
const RELEASE_URL = "https://github.com/gabrieleforestieri0912-lab/Voiceflow/releases/latest";

let autoUpdater: AutoUpdaterLike | null = null;
let checkTimer: NodeJS.Timeout | null = null;
let firstCheckTimer: NodeJS.Timeout | null = null;
let isDictating: () => boolean = () => false;
let openSettings: () => void = () => {};
let lastNotifiedVersion: string | null = null;

const listeners = new Set<(s: UpdateStatus) => void>();

let status: UpdateStatus = {
  state: "idle",
  currentVersion: app?.getVersion?.() ?? "0.0.0",
};

export function getUpdateStatus(): UpdateStatus {
  return { ...status, snoozedUntil: getSettings().updateSnoozedUntil };
}

export function onUpdateStatus(listener: (s: UpdateStatus) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emit(patch: Partial<UpdateStatus>) {
  status = { ...status, ...patch };
  const snapshot = getUpdateStatus();
  // Harness di QA (scripts/update-e2e.mjs): traccia gli stati su file.
  // Su Windows una app GUI non ha stdout affidabile, quindi l'harness legge da qui.
  const e2eLog = process.env.VOICEFLOW_UPDATE_E2E_LOG;
  if (e2eLog) {
    try {
      fs.appendFileSync(e2eLog, `${JSON.stringify({ ts: new Date().toISOString(), ...snapshot })}\n`, "utf8");
    } catch {
      // il log di test non deve mai rompere l'updater
    }
  }
  for (const l of listeners) {
    try {
      l(snapshot);
    } catch {
      // un listener rotto non deve fermare l'updater
    }
  }
}

function log(...args: unknown[]) {
  console.log("[voiceflow:update]", ...args);
  // Un'app GUI su Windows non ha stdout: durante il test e2e il log va anche su file.
  const e2eLog = process.env.VOICEFLOW_UPDATE_E2E_LOG;
  if (e2eLog) {
    try {
      fs.appendFileSync(e2eLog, `${JSON.stringify({ ts: new Date().toISOString(), log: args.map(String).join(" ") })}\n`, "utf8");
    } catch {}
  }
}

/** Carica electron-updater in modo lazy (CJS → interop default). */
async function loadAutoUpdater(): Promise<AutoUpdaterLike | null> {
  if (autoUpdater) return autoUpdater;
  try {
    const mod = (await import("electron-updater")) as unknown as {
      autoUpdater?: AutoUpdaterLike;
      default?: { autoUpdater?: AutoUpdaterLike };
    };
    autoUpdater = mod.autoUpdater ?? mod.default?.autoUpdater ?? null;
    return autoUpdater;
  } catch (e) {
    log("electron-updater non disponibile:", (e as Error).message);
    return null;
  }
}

function notifyUpdateReady(version: string) {
  if (lastNotifiedVersion === version) return;
  lastNotifiedVersion = version;
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: "VoiceFlow è pronto per aggiornarsi",
      body: `v${version} è stata scaricata. Si applica al prossimo avvio — oppure riavvia ora dalle impostazioni.`,
      silent: true,
    });
    n.on("click", () => openSettings());
    n.show();
  } catch (e) {
    log("notifica update fallita:", e);
  }
}

function snoozed(): boolean {
  const until = getSettings().updateSnoozedUntil;
  if (!until) return false;
  const ts = Date.parse(until);
  return Number.isFinite(ts) && ts > Date.now();
}

export async function checkForUpdates(opts: { manual?: boolean } = {}): Promise<UpdateStatus> {
  const updater = await loadAutoUpdater();
  if (!updater) {
    emit({ state: "error", message: "Sistema di aggiornamento non disponibile in questa build." });
    return getUpdateStatus();
  }
  if (!getSettings().autoUpdate && !opts.manual) {
    emit({ state: "disabled", autoCheck: false });
    return getUpdateStatus();
  }
  if (status.state === "checking") return getUpdateStatus();

  // In dev senza feed esplicito electron-updater non ha un app-update.yml valido.
  if (!app.isPackaged && !process.env.VOICEFLOW_UPDATE_URL) {
    emit({
      state: "idle",
      autoCheck: getSettings().autoUpdate,
      message: "Controllo aggiornamenti attivo solo nella build installata (o con VOICEFLOW_UPDATE_URL).",
    });
    return getUpdateStatus();
  }

  emit({ state: "checking", message: undefined });
  try {
    const res = await updater.checkForUpdates();
    const version = res?.updateInfo?.version;
    emit({
      lastCheckedAt: new Date().toISOString(),
      autoCheck: getSettings().autoUpdate,
      ...(version ? {} : { state: "up-to-date" as UpdateState }),
    });
  } catch (e) {
    // Errori di rete sono normali: l'utente non deve vedere un popup, solo lo stato.
    log("check fallito:", (e as Error).message);
    emit({
      state: "error",
      message: `Controllo aggiornamenti non riuscito: ${(e as Error).message}`,
      lastCheckedAt: new Date().toISOString(),
    });
  }
  return getUpdateStatus();
}

/**
 * Applica subito l'aggiornamento scaricato.
 * Rifiuta (senza errore) se l'utente sta dettando: in quel caso si applicherà
 * al prossimo riavvio, come da requisito.
 */
export function restartToUpdate(): { ok: boolean; deferred: boolean; reason?: string } {
  if (!autoUpdater) return { ok: false, deferred: false, reason: "updater non inizializzato" };
  if (status.state !== "ready") {
    return { ok: false, deferred: false, reason: "nessun aggiornamento pronto" };
  }
  if (isDictating()) {
    return {
      ok: false,
      deferred: true,
      reason: "Stai dettando: l'aggiornamento verrà applicato al prossimo avvio.",
    };
  }
  try {
    // Silenzioso (true) + riavvio automatico: l'installer NSIS gira con /S, quindi
    // l'utente non deve attraversare il wizard — è il comportamento atteso da un
    // auto-update in-app.
    autoUpdater.quitAndInstall(true, true);
    return { ok: true, deferred: false };
  } catch (e) {
    return { ok: false, deferred: false, reason: (e as Error).message };
  }
}

/** "Più tardi": silenzio per 24h. L'update resta scaricato e si applica al riavvio. */
export function snoozeUpdate(): UpdateStatus {
  const until = new Date(Date.now() + SNOOZE_MS).toISOString();
  setSetting("updateSnoozedUntil", until);
  lastNotifiedVersion = null;
  emit({ message: "Ok, te lo ricordo dopo. Si applica comunque al prossimo riavvio.", snoozedUntil: until });
  return getUpdateStatus();
}

export function setAutoUpdate(enabled: boolean): UpdateStatus {
  setSetting("autoUpdate", enabled);
  if (!enabled) {
    stopUpdater();
    emit({ state: "disabled", autoCheck: false, message: "Controllo automatico disattivato." });
    return getUpdateStatus();
  }
  emit({ autoCheck: true, state: "idle", message: undefined });
  void checkForUpdates();
  scheduleChecks();
  return getUpdateStatus();
}

function scheduleChecks() {
  if (firstCheckTimer) clearTimeout(firstCheckTimer);
  if (checkTimer) clearInterval(checkTimer);
  firstCheckTimer = setTimeout(() => {
    void checkForUpdates();
  }, FIRST_CHECK_DELAY_MS);
  checkTimer = setInterval(() => {
    void checkForUpdates();
  }, CHECK_INTERVAL_MS);
}

export function stopUpdater(): void {
  if (firstCheckTimer) clearTimeout(firstCheckTimer);
  if (checkTimer) clearInterval(checkTimer);
  firstCheckTimer = null;
  checkTimer = null;
}

export async function initUpdater(opts: {
  isDictating: () => boolean;
  openSettings: () => void;
}): Promise<UpdateStatus> {
  isDictating = opts.isDictating;
  openSettings = opts.openSettings;

  const updater = await loadAutoUpdater();
  if (!updater) {
    emit({ state: "error", message: "electron-updater non caricabile: aggiornamenti disattivati." });
    return getUpdateStatus();
  }

  // Download silenzioso in background; l'installazione avviene al riavvio o su richiesta.
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.allowPrerelease = false;
  updater.allowDowngrade = false;
  updater.logger = { info: log, warn: log, error: log, debug: () => {} };

  const feedOverride = process.env.VOICEFLOW_UPDATE_URL;
  if (feedOverride) {
    updater.forceDevUpdateConfig = true;
    updater.setFeedURL({ provider: "generic", url: feedOverride });
    log("feed override attivo:", feedOverride);
  }

  updater.on("checking-for-update", () => emit({ state: "checking" }));
  updater.on("update-available", (info: { version?: string }) => {
    emit({
      state: "available",
      pendingVersion: info?.version,
      message: `v${info?.version ?? "?"} disponibile — download in background.`,
    });
  });
  updater.on("update-not-available", () => {
    emit({ state: "up-to-date", message: "Sei già all'ultima versione.", lastCheckedAt: new Date().toISOString() });
  });
  updater.on("download-progress", (p: { percent?: number }) => {
    emit({ state: "downloading", percent: Math.round(p?.percent ?? 0) });
  });
  updater.on("update-downloaded", (info: { version?: string }) => {
    emit({
      state: "ready",
      pendingVersion: info?.version,
      percent: 100,
      message: "Aggiornamento scaricato. Si applica al prossimo riavvio.",
      lastCheckedAt: new Date().toISOString(),
    });
    // Notifica discreta, ma non se l'utente ha appena chiesto "più tardi".
    if (!snoozed()) notifyUpdateReady(info?.version ?? "nuova");
    // Solo per l'harness di QA: chiudere il ciclo senza interazione manuale.
    if (process.env.VOICEFLOW_UPDATE_E2E_AUTO_RESTART === "1") {
      setTimeout(() => {
        restartToUpdate();
      }, 1500);
    }
  });
  updater.on("error", (e: Error) => {
    log("updater error:", e?.message ?? e);
    emit({ state: "error", message: e?.message ?? "Errore aggiornamento" });
  });

  const settings = getSettings();
  if (!settings.autoUpdate) {
    emit({ state: "disabled", autoCheck: false });
    return getUpdateStatus();
  }

  emit({ autoCheck: true });
  scheduleChecks();
  return getUpdateStatus();
}

export function getReleaseUrl(): string {
  return RELEASE_URL;
}
