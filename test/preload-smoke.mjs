/**
 * Smoke test preload/contextBridge.
 *
 * Carica il preload REALE (dist-electron/preload) in una BrowserWindow nascosta con le
 * stesse webPreferences della produzione e verifica che window.voiceflow esista.
 * Serve a intercettare il caso "preload non caricato" (es. ESM + sandbox) che si
 * manifesta a runtime come window.voiceflow === undefined e rompe l'intero loop.
 *
 * Uso:  npx electron test/preload-smoke.mjs
 * Env:  SMOKE_SANDBOX=0  → carica il preload senza sandbox (per confronto)
 */
import { app, BrowserWindow } from "electron";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const preload = path.join(__dirname, "..", "dist-electron", "preload", "index.mjs");
const sandbox = process.env.SMOKE_SANDBOX !== "0";

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox,
    },
  });

  let preloadError = null;
  win.webContents.on("preload-error", (_e, file, error) => {
    preloadError = { file, message: error?.message ?? String(error) };
  });

  await win.loadURL("data:text/html,<html><body>smoke</body></html>");

  const probe = await win.webContents.executeJavaScript(
    `({ hasApi: typeof window.voiceflow, keys: window.voiceflow ? Object.keys(window.voiceflow) : null })`,
  );

  console.log("SMOKE_RESULT " + JSON.stringify({ sandbox, preload, preloadError, probe }));

  const ok = probe?.hasApi === "object" && !preloadError;
  app.exit(ok ? 0 : 1);
});
