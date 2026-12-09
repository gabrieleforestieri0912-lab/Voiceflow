import { app, BrowserWindow, Tray, ipcMain, shell, session, Notification } from "electron";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";
import { initStorage, getSettings, setSetting, TRANSCRIBE_MODELS } from "../services/storage/settings.js";
import { registerHotkey, unregisterHotkey, stopHotkey, isHotkeyActive, testHook, parseHotkey } from "./hotkey.js";
import { createTray, refreshTrayMenu, setTrayState } from "./tray.js";
import {
  initUpdater,
  getUpdateStatus,
  checkForUpdates,
  restartToUpdate,
  snoozeUpdate,
  setAutoUpdate,
  onUpdateStatus,
  stopUpdater,
  getReleaseUrl,
} from "./updater.js";
import { createOverlayWindow, updateOverlayState } from "./overlay.js";
import {
  initCrashReporting,
  reportRendererCrash,
  simulateMainCrash,
  simulateRendererCrash,
  getLastCrash,
  getCrashLogPath,
  readCrashLogTail,
} from "../services/telemetry/crash.js";
import {
  initAnalytics,
  track,
  trackOnboardingCompleted,
  trackFirstDictation,
  trackLicenseActivated,
  getAnalyticsLog,
  getAnalyticsSummary,
} from "../services/telemetry/analytics.js";
import {
  createOnboardingWindow,
  getOnboardingWindow,
  showOnboardingWindow,
  hideOnboardingWindow,
} from "./onboarding.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

process.env.APP_ROOT = path.join(__dirname, "../..");
export const MAIN_DIST = path.join(process.env.APP_ROOT, "dist-electron");
export const RENDERER_DIST = path.join(process.env.APP_ROOT, "dist");
export const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, "public") : RENDERER_DIST;

if (process.platform === "win32" && os.release().startsWith("6.1")) app.disableHardwareAcceleration();
if (process.platform === "win32") app.setAppUserModelId("com.stackup.voiceflow");

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let mainWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

const preload = path.join(__dirname, "../preload/index.mjs");
const indexHtml = path.join(RENDERER_DIST, "index.html");

let quitting = false;
(global as unknown as { __voiceflowQuitting?: boolean }).__voiceflowQuitting = false;

async function createMainWindow() {
  mainWindow = new BrowserWindow({
    title: "VoiceFlow",
    width: 920,
    height: 640,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: "#2a2b2d", // niente lampo bianco all'apertura
    show: false,
    minimizable: true,
    icon: path.join(process.env.VITE_PUBLIC ?? RENDERER_DIST, "favicon.ico"),
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Il loop di dettatura vive in questa finestra, che resta nascosta per default:
      // senza questo Chromium la mette in throttling e rallenta/ritarda MediaRecorder.
      backgroundThrottling: false,
    },
  });

  if (VITE_DEV_SERVER_URL) {
    await mainWindow.loadURL(VITE_DEV_SERVER_URL);
    mainWindow.webContents.openDevTools({ mode: "detach" });
  } else {
    await mainWindow.loadFile(indexHtml);
  }

  mainWindow.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https:")) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("did-finish-load", () => {
    mainWindow?.webContents.send("main-process-message", new Date().toLocaleString());
  });
}

function showSettingsWindow() {
  const ob = getOnboardingWindow();
  if (ob && !ob.isDestroyed() && ob.isVisible()) {
    ob.focus();
    return;
  }
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showOnboarding() {
  const existing = getOnboardingWindow();
  if (existing && !existing.isDestroyed()) {
    showOnboardingWindow();
    return;
  }
  createOnboardingWindow(preload, VITE_DEV_SERVER_URL, RENDERER_DIST);
}

function setupIpc() {
  ipcMain.handle("settings:get", async () => getSettings());
  ipcMain.handle("settings:set", async (_e, key: string, value: unknown) => {
    // Una scorciatoia non valida non viene salvata: resta quella di prima.
    if (key === "hotkey" && (typeof value !== "string" || !parseHotkey(value))) return getSettings();
    if (key === "model" && !TRANSCRIBE_MODELS.includes(value as never)) return getSettings();
    setSetting(key as never, value as never);
    if (key === "hotkey" && typeof value === "string") {
      unregisterHotkey();
      registerHotkey(value as string, handleHotkeyDown, handleHotkeyUp, handleHotkeyCancel);
    }
    if (key === "autoLaunch" && typeof value === "boolean") {
      app.setLoginItemSettings({ openAtLogin: value, openAsHidden: true });
    }
    if (key === "autoUpdate" && typeof value === "boolean") {
      setAutoUpdate(value);
      refreshTrayMenu();
    }
    return getSettings();
  });

  // --- Auto-update (Giorno 6, Fase 3) ---
  ipcMain.handle("update:getStatus", () => getUpdateStatus());
  ipcMain.handle("update:info", () => ({
    currentVersion: app.getVersion(),
    releaseUrl: getReleaseUrl(),
    packaged: app.isPackaged,
  }));
  ipcMain.handle("update:check", async () => {
    const s = await checkForUpdates({ manual: true });
    refreshTrayMenu();
    return s;
  });
  ipcMain.handle("update:restartNow", () => {
    const res = restartToUpdate();
    refreshTrayMenu();
    return { ...res, status: getUpdateStatus() };
  });
  ipcMain.handle("update:snooze", () => {
    const s = snoozeUpdate();
    refreshTrayMenu();
    return s;
  });

  ipcMain.handle("overlay:getState", () => ({ isHotkeyActive: isHotkeyActive() }));
  ipcMain.on("renderer:recording-state", (_e, state: string) => {
    updateOverlayState(overlayWindow, state);
    setTrayState(state);
  });
  ipcMain.on("renderer:level", (_e, level: number) => overlayWindow?.webContents.send("overlay:level", level));

  ipcMain.handle(
    "transcription:transcribe",
    async (_e, payload: { audioBase64: string; mimeType: string; language?: string; vocabulary?: string[] }) => {
      try {
        const { transcribeInMain } = await import("./transcription.js");
        const res = await transcribeInMain(payload);
        // Normalizza per il renderer: { text } | { error }
        if ("text" in res) return { ok: true, text: res.text };
        return { ok: false, error: res.error, code: (res as { code?: string }).code };
      } catch (err) {
        return { ok: false, error: `Errore interno trascrizione: ${(err as Error).message}`, code: "MAIN_CRASH" };
      }
    },
  );

  ipcMain.handle("input:injectText", async (_e, text: string) => {
    const { injectText } = await import("../services/input-injection/inject.js");
    const res = await injectText(text);
    if (res.ok) trackFirstDictation();
    if (text.trim() && getSettings().saveHistory) setSetting("history", [{ text, at: new Date().toISOString() }, ...getSettings().history].slice(0, 100));
    return res;
  });

  ipcMain.handle("tray:update", async () => true);
  ipcMain.handle("app:getVersion", () => app.getVersion());
  ipcMain.handle("app:getPath", (_e, name: string) => app.getPath(name as never));

  // --- Telemetry / crash reporting ---
  ipcMain.handle("analytics:track", (_e, name: string, props?: Record<string, string | number | boolean>) => {
    // whitelist eventi: evita PII arbitraria
    const allowed = new Set(["app_installed", "onboarding_completed", "first_dictation_completed", "license_activated"]);
    if (!allowed.has(name)) return { ok: false, error: "evento non consentito" };
    track(name as never, props);
    return { ok: true };
  });
  ipcMain.handle("analytics:get", () => ({ log: getAnalyticsLog(), summary: getAnalyticsSummary() }));
  ipcMain.handle("analytics:licenseActivated", (_e, plan?: string) => {
    trackLicenseActivated(plan);
    return { ok: true };
  });

  ipcMain.handle("crash:reportRenderer", (_e, payload: { message: string; stack?: string; type?: string }) => {
    reportRendererCrash(payload);
    return { ok: true };
  });
  ipcMain.handle("crash:simulateMain", () => simulateMainCrash());
  ipcMain.handle("crash:simulateRenderer", () => simulateRendererCrash());
  ipcMain.handle("crash:getLast", () => getLastCrash());
  ipcMain.handle("crash:getLogPath", () => getCrashLogPath());
  ipcMain.handle("crash:getTail", (_e, lines?: number) => readCrashLogTail(lines ?? 50));
  ipcMain.handle("diagnostics:get", () => ({
    version: app.getVersion(),
    crashLogPath: getCrashLogPath(),
    crashTail: readCrashLogTail(30),
    lastCrash: getLastCrash(),
    analytics: getAnalyticsSummary(),
    settings: getSettings(),
    platform: process.platform,
    arch: process.arch,
  }));

  ipcMain.handle("permissions:checkHook", async () => {
    try {
      const res = await testHook();
      return { ok: res.ok, reason: res.reason, canRetry: res.canRetry };
    } catch (e) {
      return { ok: false, reason: (e as Error).message, canRetry: true };
    }
  });

  ipcMain.handle("permissions:checkMic", async () => {
    // Il main non può fare getUserMedia; il check reale è nel renderer (getUserMedia).
    return {
      state: "prompt",
      message:
        "Verifica microfono eseguita lato renderer: se vedi questa scritta, clicca Riprova — il controllo getUserMedia verrà rieseguito nella finestra di onboarding.",
      canOpenSettings: true,
    };
  });

  ipcMain.handle("permissions:openMicSettings", async () => {
    try {
      await shell.openExternal("ms-settings:privacy-microphone");
      return { ok: true };
    } catch (e) {
      try {
        const { exec } = await import("node:child_process");
        exec("start ms-settings:privacy-microphone");
        return { ok: true };
      } catch {
        return { ok: false, error: (e as Error).message };
      }
    }
  });

  ipcMain.handle("onboarding:complete", async () => {
    setSetting("onboarding_completed", true);
    setSetting("onboarding_completed_at", new Date().toISOString());
    trackOnboardingCompleted();
    return getSettings();
  });

  ipcMain.handle("onboarding:skip", async () => getSettings());

  ipcMain.handle("onboarding:minimizeToTray", async () => {
    const ob = getOnboardingWindow();
    hideOnboardingWindow();
    mainWindow?.hide();
    const hotkey = (getSettings().hotkey as string) || "Ctrl+Spazio";
    try {
      if (Notification.isSupported()) {
        const n = new Notification({
          title: "VoiceFlow è pronto",
          body: `Premi ${hotkey} per iniziare a dettare — funziona in qualsiasi app.`,
          silent: false,
        });
        n.on("click", () => {
          showSettingsWindow();
        });
        n.show();
      }
    } catch (e) {
      console.warn("[voiceflow] notification failed", e);
    }
    void ob;
    return true;
  });

  ipcMain.handle("onboarding:reset", async () => {
    setSetting("onboarding_completed", false);
    setSetting("onboarding_completed_at", null);
    showOnboarding();
    return getSettings();
  });
}

let isRecording = false;

function sendAll(channel: string) {
  mainWindow?.webContents.send(channel);
  overlayWindow?.webContents.send(channel);
  getOnboardingWindow()?.webContents.send(channel);
}

function handleHotkeyDown() {
  // Modalità avvia/ferma: la seconda pressione chiude la registrazione.
  if (isRecording && getSettings().hotkeyMode === "toggle") return void stopRecording();
  if (isRecording) return;
  isRecording = true;
  updateOverlayState(overlayWindow, "recording");
  mainWindow?.webContents.send("hotkey:down");
  overlayWindow?.webContents.send("hotkey:down");
  getOnboardingWindow()?.webContents.send("hotkey:down");
}

function handleHotkeyUp() {
  if (getSettings().hotkeyMode === "toggle") return;
  stopRecording();
}

function stopRecording() {
  if (!isRecording) return;
  isRecording = false;
  updateOverlayState(overlayWindow, "processing");
  mainWindow?.webContents.send("hotkey:up");
  overlayWindow?.webContents.send("hotkey:up");
  getOnboardingWindow()?.webContents.send("hotkey:up");
}

function handleHotkeyCancel() {
  if (!isRecording) return;
  isRecording = false;
  updateOverlayState(overlayWindow, "idle");
  setTrayState("idle");
  sendAll("hotkey:cancel");
}

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === "media" || permission === "mediaKeySystem") callback(true);
    else callback(false);
  });

  session.defaultSession.setPermissionCheckHandler((_wc, permission) => {
    if (permission === "media") return true;
    return false;
  });

  await initStorage();
  initCrashReporting();
  initAnalytics();

  await createMainWindow();
  overlayWindow = createOverlayWindow(preload, VITE_DEV_SERVER_URL, RENDERER_DIST);

  const settings = getSettings();
  if (settings.autoLaunch) {
    app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true });
  }

  const hotkey = (settings.hotkey as string) || "Ctrl+Space";
  try {
    registerHotkey(hotkey, handleHotkeyDown, handleHotkeyUp, handleHotkeyCancel);
  } catch (err) {
    console.error("[voiceflow] hotkey registration failed:", err);
  }

  tray = createTray({
    onShowSettings: showSettingsWindow,
    onShowOnboarding: showOnboarding,
    onToggleHotkey: () => {
      if (isHotkeyActive()) {
        unregisterHotkey();
      } else {
        registerHotkey(getSettings().hotkey || "Ctrl+Space", handleHotkeyDown, handleHotkeyUp, handleHotkeyCancel);
      }
    },
    onQuit: () => {
      quitting = true;
      (global as unknown as { __voiceflowQuitting?: boolean }).__voiceflowQuitting = true;
      app.quit();
    },
    isHotkeyActive,
    getUpdateStatus,
    onCheckUpdates: () => {
      void checkForUpdates({ manual: true }).then(() => refreshTrayMenu());
    },
    onRestartForUpdate: () => {
      const res = restartToUpdate();
      refreshTrayMenu();
      if (res.deferred) showSettingsWindow();
    },
  });

  setupIpc();

  // Auto-update: controllo silenzioso in background, notifica discreta solo
  // quando l'update è pronto, e mai un riavvio mentre si sta dettando.
  onUpdateStatus((s) => {
    refreshTrayMenu();
    mainWindow?.webContents.send("update:status", s);
    getOnboardingWindow()?.webContents.send("update:status", s);
  });
  void initUpdater({ isDictating: () => isRecording, openSettings: showSettingsWindow });

  const onboardingDone = settings.onboarding_completed;
  if (!onboardingDone) {
    createOnboardingWindow(preload, VITE_DEV_SERVER_URL, RENDERER_DIST);
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    else showSettingsWindow();
  });
});

app.on("window-all-closed", () => {});

app.on("second-instance", () => {
  showSettingsWindow();
});

app.on("before-quit", () => {
  quitting = true;
  (global as unknown as { __voiceflowQuitting?: boolean }).__voiceflowQuitting = true;
  stopUpdater();
  stopHotkey();
  tray?.destroy();
});

declare global {
  namespace Electron {
    interface App {
      isQuitting: boolean;
    }
  }
}

app.isQuitting = false;
