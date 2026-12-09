/**
 * Smoke test del LOOP lato MAIN (processo Electron reale).
 *
 * Usa i moduli sorgente compilati in .smoke-build:
 *  - storage/settings  → init + get/set + persistenza su disco
 *  - main/hotkey       → registrazione reale via uiohook-napi, pilotata con tasti
 *                        sintetizzati da nut-js (key-down/key-up distinti, no doppio trigger)
 *  - input-injection   → clipboard swap + Ctrl+V REALE in un campo di testo focalizzato
 *
 * Uso:  npx electron test/main-loop-smoke.mjs
 */
import { app, BrowserWindow, clipboard } from "electron";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const buildDir = path.join(__dirname, "..", ".smoke-build");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  :: " + JSON.stringify(detail) : ""}`);
}

const load = (rel) => import(pathToFileURL(path.join(buildDir, rel)).href);

// userData isolato: non tocchiamo i dati reali dell'app
app.setPath("userData", path.join(os.tmpdir(), "voiceflow-smoke-" + Date.now()));

async function main() {
  const settingsMod = await load("services/storage/settings.js");
  const injectMod = await load("services/input-injection/inject.js");
  const hotkeyMod = await load("main/hotkey.js");
  const { keyboard, Key } = await import("@nut-tree-fork/nut-js");

  // ---------------------------------------------------------------- 1) storage
  await settingsMod.initStorage();
  const defaults = settingsMod.getSettings();
  check("storage: default hotkey Ctrl+Space", defaults.hotkey === "Ctrl+Space", defaults);

  settingsMod.setSetting("language", "it");
  settingsMod.setSetting("audioDeviceId", "dev-123");
  const after = settingsMod.getSettings();
  check("storage: set/get persiste in memoria", after.language === "it" && after.audioDeviceId === "dev-123", after);

  await settingsMod.initStorage(); // ri-init: simula rilettura
  const reread = settingsMod.getSettings();
  check("storage: i valori sopravvivono a una ri-inizializzazione", reread.language === "it", reread);
  check("storage: backend = electron-store (nessun modulo nativo)", settingsMod.getStorageBackend() === "electron-store", {
    backend: settingsMod.getStorageBackend(),
  });

  const files = fs.readdirSync(app.getPath("userData")).filter((f) => f.startsWith("voiceflow"));
  check("storage: file di persistenza creato su disco", files.length > 0, files);

  // ------------------------------------------------------- 2) hotkey push-to-talk
  const order = [];
  let downs = 0;
  let ups = 0;
  const registered = await hotkeyMod.registerHotkey(
    "Ctrl+Space",
    () => { downs++; order.push("down"); },
    () => { ups++; order.push("up"); },
  );
  check("hotkey: registrata", registered === true && hotkeyMod.isHotkeyActive() === true, { registered, active: hotkeyMod.isHotkeyActive() });
  await sleep(250);

  // hold: Ctrl↓ Space↓ (con auto-repeat simulato) → Space↑ Ctrl↑
  await keyboard.pressKey(Key.LeftControl);
  await sleep(60);
  await keyboard.pressKey(Key.Space);
  await sleep(120);
  await keyboard.pressKey(Key.Space); // auto-repeat: non deve ri-attivare
  await sleep(150);
  await keyboard.releaseKey(Key.Space);
  await sleep(60);
  await keyboard.releaseKey(Key.LeftControl);
  await sleep(500);

  check("hotkey: un solo down nonostante l'auto-repeat", downs === 1, { downs, ups, order });
  check("hotkey: un solo up alla pressione key-up", ups === 1, { downs, ups, order });
  check("hotkey: ordine corretto down→up", order.join(",") === "down,up", order);

  // scorciatoia personalizzata: parsing e combinazione reale Ctrl+Shift+F9
  const p = hotkeyMod.parseHotkey;
  check(
    "hotkey: parsing combinazioni valide e non valide",
    JSON.stringify(p("Ctrl+Shift+D")) === JSON.stringify({ mods: ["Ctrl", "Shift"], key: "D" }) &&
      p("F8")?.key === "F8" && p("Win+space")?.key === "Space" &&
      p("D") === null && p("Ctrl+Shift") === null && p("Ctrl+D+E") === null && p("Ctrl+Tab") === null,
    { ok: p("Ctrl+Shift+D"), letterOnly: p("D") },
  );
  hotkeyMod.unregisterHotkey();
  await hotkeyMod.registerHotkey("Ctrl+Shift+F9", () => { downs++; order.push("down"); }, () => { ups++; order.push("up"); });
  await sleep(200);
  await keyboard.pressKey(Key.LeftControl);
  await keyboard.pressKey(Key.LeftShift);
  await keyboard.pressKey(Key.F9);
  await sleep(150);
  await keyboard.releaseKey(Key.F9);
  await sleep(60);
  await keyboard.releaseKey(Key.LeftShift);
  await keyboard.releaseKey(Key.LeftControl);
  await sleep(400);
  check("hotkey: Ctrl+Shift+F9 personalizzata → down e up", downs === 2 && ups === 2, { downs, ups, order });
  await keyboard.pressKey(Key.LeftControl);
  await keyboard.pressKey(Key.Space);
  await keyboard.releaseKey(Key.Space);
  await keyboard.releaseKey(Key.LeftControl);
  await sleep(300);
  check("hotkey: la vecchia Ctrl+Space non risponde più", downs === 2, { downs });

  // dopo lo stop, la hotkey non deve più rispondere
  hotkeyMod.stopHotkey();
  await sleep(150);
  await keyboard.pressKey(Key.LeftControl);
  await keyboard.pressKey(Key.Space);
  await keyboard.releaseKey(Key.Space);
  await keyboard.releaseKey(Key.LeftControl);
  await sleep(300);
  check("hotkey: stop() disattiva i callback", downs === 2 && ups === 2, { downs, ups, active: hotkeyMod.isHotkeyActive() });

  // ------------------------------------------------------------ 3) iniezione
  const win = new BrowserWindow({ width: 420, height: 160, show: true, alwaysOnTop: true, title: "VoiceFlow smoke target" });
  await win.loadURL("data:text/html,<html><body style='margin:0'><input id='t' style='width:100%;height:60px;font-size:20px'></body></html>");
  await win.webContents.executeJavaScript("document.getElementById('t').focus()");
  win.show();
  win.focus();
  app.focus({ steal: true });
  await sleep(700);
  const focused = win.isFocused();
  check("iniezione: finestra di test focalizzata (precondizione)", focused, { focused });

  clipboard.writeText("ORIGINALE");
  const res = await injectMod.injectText("prova incolla");
  await sleep(400);
  const value = await win.webContents.executeJavaScript("document.getElementById('t').value");
  await sleep(1400);
  const restored = clipboard.readText();

  if (focused) {
    check("iniezione: Ctrl+V reale incolla nel campo attivo", value === "prova incolla", { value, res });
  } else {
    console.log("SKIP  iniezione: Ctrl+V reale (finestra non focalizzata a livello OS in questo ambiente)");
  }
  check("iniezione: ritorna ok", res.ok === true, res);
  check("iniezione: clipboard originale ripristinata", restored === "ORIGINALE", { restored });

  // testo vuoto
  const empty = await injectMod.injectText("   ");
  check("iniezione: testo vuoto rifiutato", empty.ok === false, empty);

  const failed = results.filter((r) => !r.ok);
  console.log("SMOKE_SUMMARY " + JSON.stringify({ total: results.length, failed: failed.map((f) => f.name) }));
  app.exit(failed.length ? 1 : 0);
}

app.whenReady().then(() =>
  main().catch((e) => {
    console.log("SMOKE_SUMMARY " + JSON.stringify({ crashed: String(e && e.stack) }));
    app.exit(1);
  }),
);
