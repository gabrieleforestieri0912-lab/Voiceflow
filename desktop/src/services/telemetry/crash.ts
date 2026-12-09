/**
 * Crash reporting minimale — main + renderer.
 *
 * Main: intercetta uncaughtException / unhandledRejection, scrive su file
 * in userData/logs/crash.log e mantiene ultimo crash in memory + in store.
 * Renderer: window.onerror / onunhandledrejection → IPC "crash:renderer" → stesso file.
 *
 * Futuro @sentry/electron: sostituire appendLog con Sentry.captureException,
 * mantenendo lo stesso hook per backward-compat. Vedere analytics.ts per motivazione defer.
 */

import { app } from "electron";
import fs from "node:fs";
import path from "node:path";

type CrashEntry = {
  scope: "main" | "renderer";
  type: "uncaughtException" | "unhandledRejection" | "rendererError" | "manualTest";
  message: string;
  stack?: string;
  ts: string;
};

let lastCrash: CrashEntry | null = null;
let logFilePath: string | null = null;

function getLogFile(): string {
  if (logFilePath) return logFilePath;
  const dir = path.join(app.getPath("userData"), "logs");
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // ignore
  }
  logFilePath = path.join(dir, "voiceflow-crash.log");
  return logFilePath;
}

function appendLog(entry: CrashEntry): void {
  lastCrash = entry;
  const line = JSON.stringify(entry) + "\n";
  try {
    fs.appendFileSync(getLogFile(), line, "utf8");
  } catch {
    // ignore — almeno teniamo lastCrash in memoria
  }
  console.error(`[crash:${entry.scope}] ${entry.type}: ${entry.message}`, entry.stack ?? "");
}

export function initCrashReporting(): void {
  process.on("uncaughtException", (err) => {
    appendLog({
      scope: "main",
      type: "uncaughtException",
      message: err?.message ?? String(err),
      stack: err?.stack,
      ts: new Date().toISOString(),
    });
    // Non usciamo — l'app resta in tray; il log basta per diagnostica.
  });

  process.on("unhandledRejection", (reason) => {
    const err = reason as Error;
    appendLog({
      scope: "main",
      type: "unhandledRejection",
      message: err?.message ?? String(reason),
      stack: err?.stack,
      ts: new Date().toISOString(),
    });
  });
}

export function reportRendererCrash(payload: { message: string; stack?: string; type?: string }): void {
  appendLog({
    scope: "renderer",
    type: (payload.type as CrashEntry["type"]) ?? "rendererError",
    message: payload.message,
    stack: payload.stack,
    ts: new Date().toISOString(),
  });
}

export function simulateMainCrash(): CrashEntry {
  const entry: CrashEntry = {
    scope: "main",
    type: "manualTest",
    message: "Simulated main crash (test button)",
    stack: new Error("Simulated main crash").stack,
    ts: new Date().toISOString(),
  };
  appendLog(entry);
  return entry;
}

export function simulateRendererCrash(): CrashEntry {
  // Chiamato via IPC dal renderer — logga come renderer per distinguere lo scope.
  const entry: CrashEntry = {
    scope: "renderer",
    type: "manualTest",
    message: "Simulated renderer crash (test button)",
    stack: new Error("Simulated renderer crash").stack,
    ts: new Date().toISOString(),
  };
  appendLog(entry);
  return entry;
}

export function getLastCrash(): CrashEntry | null {
  return lastCrash;
}

export function getCrashLogPath(): string {
  return getLogFile();
}

export function readCrashLogTail(lines = 50): string {
  try {
    const text = fs.readFileSync(getLogFile(), "utf8");
    const all = text.trim().split("\n");
    return all.slice(-lines).join("\n");
  } catch {
    return "(nessun log ancora)";
  }
}
