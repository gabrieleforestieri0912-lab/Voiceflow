/**
 * Analytics minimale, privacy-first.
 *
 * Scelta (Giorno 5 — Fase 4): restiamo leggeri coerente con "defer infrastructure until demand proven".
 * Non usiamo @sentry/electron ora: peserebbe bundle + richiede DSN/consenso esplicito e invia stack
 * a terzi di default. Qui tracciamo solo 4 eventi aggregati, anonimi, senza contenuto della dettatura,
 * persistiti localmente in electron-store; invio cloud solo se l'utente è opt-in e non prima.
 *
 * Aggiungere Sentry in futuro: `npm i @sentry/electron`, poi in src/main/index.ts
 *   import * as Sentry from "@sentry/electron";
 *   Sentry.init({ dsn: process.env.SENTRY_DSN, enableNative: true });
 * e fare forwarding di track() → Sentry.captureMessage / captureException.
 */

import { app } from "electron";
import { getSettings, setSetting } from "../storage/settings.js";

export type AnalyticsEventName =
  | "app_installed"
  | "onboarding_completed"
  | "first_dictation_completed"
  | "license_activated";

type AnalyticsEvent = {
  name: AnalyticsEventName;
  ts: string;
  props?: Record<string, string | number | boolean>;
};

let memoryLog: AnalyticsEvent[] = [];
const MAX_LOG = 200;

/** Chiamata una volta all'avvio del main, dopo initStorage(). */
export function initAnalytics(): void {
  // app_installed: fire-once la prima volta che l'app gira su questo userData.
  const s = getSettings() as unknown as Record<string, unknown>;
  if (!s["__analytics_installed_at"]) {
    const now = new Date().toISOString();
    setSetting("__analytics_installed_at" as never, now as never);
    track("app_installed", { version: app.getVersion() });
  }
}

export function track(name: AnalyticsEventName, props?: Record<string, string | number | boolean>): void {
  const ev: AnalyticsEvent = { name, ts: new Date().toISOString(), props };
  memoryLog.push(ev);
  if (memoryLog.length > MAX_LOG) memoryLog = memoryLog.slice(-MAX_LOG);

  // Persisti contatori aggregati (non PII) in store — utile per diagnostica locale.
  try {
    const key = `__analytics_count_${name}` as never;
    const prev = (getSettings() as unknown as Record<string, unknown>)[key as string];
    const n = typeof prev === "number" ? prev : 0;
    setSetting(key, (n + 1) as never);

    // Flag first_dictation_completed già tracciato
    if (name === "first_dictation_completed") {
      setSetting("__analytics_first_dictation_at" as never, ev.ts as never);
    }
    if (name === "onboarding_completed") {
      setSetting("__analytics_onboarding_at" as never, ev.ts as never);
    }
  } catch {
    // ignore
  }

  console.log(`[analytics] ${name}`, props ?? "");
}

export function trackOnboardingCompleted(): void {
  track("onboarding_completed");
}

export function trackFirstDictation(): void {
  const s = getSettings() as unknown as Record<string, unknown>;
  if (s["__analytics_first_dictation_at"]) return; // once
  track("first_dictation_completed");
}

export function trackLicenseActivated(plan?: string): void {
  track("license_activated", plan ? { plan } : undefined);
}

export function getAnalyticsLog(): AnalyticsEvent[] {
  return [...memoryLog];
}

export function getAnalyticsSummary(): Record<string, unknown> {
  const s = getSettings() as unknown as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const k of Object.keys(s)) {
    if (k.startsWith("__analytics_")) summary[k] = s[k];
  }
  summary["memoryLogLength"] = memoryLog.length;
  summary["lastEvents"] = memoryLog.slice(-10);
  return summary;
}
