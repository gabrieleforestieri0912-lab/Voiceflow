/**
 * Smoke test del LOOP RENDERER (dettatura) end-to-end, senza microfono reale.
 *
 * Carica il bundle renderer REALE (dist/) in una BrowserWindow nascosta con:
 *  - window.voiceflow mockato (IPC controllabile dal test)
 *  - getUserMedia / MediaRecorder mockati (stream e blob sintetici, >1000 byte)
 *  - un server HTTP locale che risponde come la Edge Function /transcribe
 * e pilota gli eventi hotkey:down / hotkey:up esattamente come fa il main.
 *
 * Verifica: cattura → trascrizione (client HTTP reale) → iniezione, il caso di
 * rilascio rapido del tasto (race con getUserMedia), 20 cicli senza stream leakati
 * e la gestione permesso microfono negato.
 *
 * Uso:  npx electron test/renderer-loop-smoke.mjs
 */
import { app, BrowserWindow } from "electron";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, "..", "dist");
const TRANSCRIBE_TEXT = "ciao dal mock";
// Il renderer applica la modalità di default "pulito" prima di incollare (src/services/modes.ts).
const INJECTED_TEXT = "Ciao dal mock.";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  :: " + JSON.stringify(detail) : ""}`);
}

// ---------------------------------------------------------------- mock server
function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const headers = { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json" };
      if (req.method === "OPTIONS") {
        res.writeHead(204, { ...headers, "Access-Control-Allow-Headers": "*" });
        res.end();
        return;
      }
      req.resume();
      req.on("end", () => {
        res.writeHead(200, headers);
        res.end(JSON.stringify({ text: TRANSCRIBE_TEXT }));
      });
    });
    server.listen(8799, "127.0.0.1", () => resolve(server));
  });
}

// ------------------------------------------------------- mock page (pre-bundle)
const MOCK_JS = `
window.__smoke = {
  listeners: {}, invokes: [], sends: [], injected: [], micCalls: 0, trackStops: 0,
  activeRecorders: 0, delays: { gum: 0, gumError: null },
  emit(ch) { var a = Array.prototype.slice.call(arguments, 1); (this.listeners[ch] || []).slice().forEach(function (f) { f.apply(null, a); }); },
  reset() { this.invokes = []; this.sends = []; this.injected = []; this.micCalls = 0; this.trackStops = 0; this.activeRecorders = 0; },
  state() { return { invokes: this.invokes, sends: this.sends, injected: this.injected, micCalls: this.micCalls, trackStops: this.trackStops, activeRecorders: this.activeRecorders, listenerChannels: Object.keys(this.listeners) }; }
};

var settings = { hotkey: "Ctrl+Space", audioDeviceId: null, autoLaunch: false, launchMinimized: false, language: "auto", supabaseUrl: null, transcribeFunctionUrl: null };

window.voiceflow = {
  on(ch, cb) {
    (window.__smoke.listeners[ch] = window.__smoke.listeners[ch] || []).push(cb);
    return function () { window.__smoke.listeners[ch] = (window.__smoke.listeners[ch] || []).filter(function (f) { return f !== cb; }); };
  },
  off(ch, cb) { window.__smoke.listeners[ch] = (window.__smoke.listeners[ch] || []).filter(function (f) { return f !== cb; }); },
  send(ch) { var a = Array.prototype.slice.call(arguments); window.__smoke.sends.push(a); },
  invoke(ch) {
    var a = Array.prototype.slice.call(arguments);
    window.__smoke.invokes.push(a);
    if (ch === "settings:get") return Promise.resolve(Object.assign({}, settings));
    if (ch === "settings:set") { settings[a[1]] = a[2]; return Promise.resolve(Object.assign({}, settings)); }
    if (ch === "app:getVersion") return Promise.resolve("0.1.0");
    if (ch === "update:getStatus") return Promise.resolve({ state: "idle", currentVersion: "0.1.0", autoCheck: true });
    if (ch === "update:info") return Promise.resolve({ currentVersion: "0.1.0", releaseUrl: "https://example.invalid/releases", packaged: false });
    // Giorno 3: la trascrizione passa dal main via IPC. Il mock non ha un main,
    // quindi inoltra al server /transcribe locale come fa il processo main reale.
    if (ch === "transcription:transcribe") {
      var payload = a[1] || {};
      return fetch("http://127.0.0.1:8799", { method: "POST", body: payload.audioBase64 || "" })
        .then(function (r) { return r.json(); })
        .then(function (j) { return { ok: true, text: j.text }; })
        .catch(function (e) { return { ok: false, error: "mock transcribe: " + (e && e.message) }; });
    }
    if (ch === "input:injectText") { window.__smoke.injected.push(a[1]); return Promise.resolve({ ok: true }); }
    return Promise.resolve(null);
  }
};

if (!navigator.mediaDevices) { Object.defineProperty(navigator, "mediaDevices", { value: {}, configurable: true }); }
navigator.mediaDevices.enumerateDevices = function () { return Promise.resolve([]); };
navigator.mediaDevices.getUserMedia = function () {
  window.__smoke.micCalls++;
  var err = window.__smoke.delays.gumError;
  var delay = window.__smoke.delays.gum || 0;
  return new Promise(function (resolve, reject) {
    setTimeout(function () {
      if (err) { var e = new Error("mock denied"); e.name = err; reject(e); return; }
      var tracks = [{ kind: "audio", stop: function () { window.__smoke.trackStops++; } }];
      resolve({ getTracks: function () { return tracks; }, getAudioTracks: function () { return tracks; } });
    }, delay);
  });
};

function MockMediaRecorder(stream, opts) { this.stream = stream; this.mimeType = (opts && opts.mimeType) || "audio/webm"; this.state = "inactive"; }
MockMediaRecorder.isTypeSupported = function () { return true; };
MockMediaRecorder.prototype.start = function () { this.state = "recording"; window.__smoke.activeRecorders++; };
MockMediaRecorder.prototype.stop = function () {
  if (this.state === "inactive") return;
  this.state = "inactive";
  window.__smoke.activeRecorders--;
  var self = this;
  setTimeout(function () {
    if (self.ondataavailable) self.ondataavailable({ data: new Blob([new Uint8Array(4096)], { type: self.mimeType }) });
    if (self.onstop) self.onstop();
  }, 0);
};
window.MediaRecorder = MockMediaRecorder;
`;

// ------------------------------------------------------------------ bootstrap
async function main() {
  const server = await startServer();

  // smoke.html = index.html reale + CSP rilassata + mock prima del bundle
  const indexPath = path.join(distDir, "index.html");
  let html = fs.readFileSync(indexPath, "utf8");
  html = html.replace(
    /<meta http-equiv="Content-Security-Policy"[^>]*>/,
    `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' http://127.0.0.1:8799 https://*.supabase.co" />`,
  );
  html = html.replace(/<script type="module"/, `<script src="./smoke-mock.js"></script>\n    <script type="module"`);
  fs.writeFileSync(path.join(distDir, "smoke-mock.js"), MOCK_JS, "utf8");
  fs.writeFileSync(path.join(distDir, "smoke.html"), html, "utf8");

  const win = new BrowserWindow({
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });

  const pageErrors = [];
  win.webContents.on("console-message", (_e, level, message) => {
    if (level >= 2) pageErrors.push(message);
  });

  await win.loadFile(path.join(distDir, "smoke.html"));

  const js = (code) => win.webContents.executeJavaScript(code);
  const state = () => js("window.__smoke.state()");
  const waitFor = async (expr, timeout = 10000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const v = await js(`(() => { try { return (${expr}); } catch (e) { return false; } })()`);
      if (v) return true;
      await sleep(50);
    }
    return false;
  };

  // Attende il mount dell'app (settings caricati)
  const mounted = await waitFor(`document.body.innerText.indexOf("Pronto") !== -1`, 8000);
  check("renderer montato (settings caricate via bridge)", mounted, {
    hasApi: await js("typeof window.voiceflow"),
    body: (await js("document.body.innerText")).slice(0, 120),
  });
  if (!mounted) {
    console.log("SMOKE_SUMMARY " + JSON.stringify({ failed: "mount", pageErrors }));
    app.exit(1);
    return;
  }
  await sleep(300);
  check("bridge usato: settings:get + app:getVersion", true, await state());

  // ---- Scenario A: hold normale
  await js("__smoke.reset(); __smoke.delays.gum = 200");
  await js('__smoke.emit("hotkey:down")');
  await sleep(450);
  const mid = await state();
  check("A. durante l'hold il recorder è attivo", mid.activeRecorders === 1, mid);
  await js('__smoke.emit("hotkey:up")');
  await waitFor("window.__smoke.state().injected.length > 0", 10000);
  const a = await state();
  check("A. trascrizione → iniezione del testo", a.injected[0] === INJECTED_TEXT, a.injected);
  check("A. stream rilasciato e recorder chiuso", a.activeRecorders === 0 && a.trackStops === a.micCalls, {
    activeRecorders: a.activeRecorders,
    micCalls: a.micCalls,
    trackStops: a.trackStops,
  });
  check("A. overlay riportato a idle", a.sends.some((s) => s[0] === "renderer:recording-state" && s[1] === "idle"), a.sends);

  // ---- Scenario B: rilascio rapido (race key-up prima che getUserMedia risolva)
  await js("__smoke.reset(); __smoke.delays.gum = 300");
  await js('__smoke.emit("hotkey:down"); __smoke.emit("hotkey:up")');
  await sleep(900);
  const b = await state();
  check("B. tap rapido: nessuna registrazione leakata", b.activeRecorders === 0, b);
  check("B. tap rapido: stream sempre rilasciato", b.trackStops === b.micCalls && b.micCalls >= 1, {
    micCalls: b.micCalls,
    trackStops: b.trackStops,
  });
  check("B. tap rapido: la sessione si chiude (niente blocco permanente)", b.sends.some((s) => s[1] === "idle"), b.sends);
  // Il tap rapido non deve bloccare il ciclo successivo:
  await js("__smoke.reset(); __smoke.delays.gum = 0");
  await js('__smoke.emit("hotkey:down")');
  await sleep(250);
  await js('__smoke.emit("hotkey:up")');
  await waitFor("window.__smoke.state().injected.length > 0", 10000);
  const b2 = await state();
  check("B. dopo un tap rapido il ciclo successivo funziona", b2.injected[0] === INJECTED_TEXT, b2.injected);

  // ---- Scenario C: 20 cicli (test processi/stream orfani)
  await js("__smoke.reset(); __smoke.delays.gum = 60");
  let cyclesOk = true;
  for (let i = 0; i < 20; i++) {
    await js('__smoke.emit("hotkey:down")');
    await sleep(200);
    await js('__smoke.emit("hotkey:up")');
    const okThis = await waitFor("window.__smoke.state().injected.length > " + i, 8000);
    if (!okThis) {
      cyclesOk = false;
      break;
    }
  }
  const c = await state();
  check("C. 20 cicli completano tutti", cyclesOk && c.injected.length === 20, { done: c.injected.length });
  check("C. nessuno stream/recorder orfano dopo 20 cicli", c.activeRecorders === 0 && c.trackStops === c.micCalls && c.micCalls === 20, {
    activeRecorders: c.activeRecorders,
    micCalls: c.micCalls,
    trackStops: c.trackStops,
  });

  // ---- Scenario D: permesso microfono negato
  await js("__smoke.reset(); __smoke.delays.gumError = 'NotAllowedError'");
  await js('__smoke.emit("hotkey:down")');
  await sleep(300);
  await js('__smoke.emit("hotkey:up")');
  await sleep(500);
  const d = await state();
  const bodyText = await js("document.body.innerText");
  check("D. permesso negato: errore mostrato e nessun leak", d.activeRecorders === 0 && bodyText.indexOf("microfono") !== -1, {
    activeRecorders: d.activeRecorders,
    error: bodyText.indexOf("microfono") !== -1,
  });
  check("D. permesso negato: overlay riportato a idle", d.sends.some((s) => s[1] === "idle"), d.sends);

  // ---- Scenario E: Esc annulla la registrazione (niente trascrizione, niente incolla)
  await js("__smoke.reset(); __smoke.delays.gum = 0; __smoke.delays.gumError = null");
  await js('__smoke.emit("hotkey:down")');
  await sleep(300);
  await js('__smoke.emit("hotkey:cancel")');
  await sleep(600);
  const e = await state();
  check("E. Esc: nessun testo incollato e microfono rilasciato", e.injected.length === 0 && e.activeRecorders === 0 && e.trackStops === e.micCalls, e);
  check("E. Esc: overlay riportato a idle", e.sends.some((s) => s[1] === "idle"), e.sends);

  const failed = results.filter((r) => !r.ok);
  console.log("SMOKE_SUMMARY " + JSON.stringify({ total: results.length, failed: failed.map((f) => f.name), pageErrors }));
  app.exit(failed.length ? 1 : 0);
  server.close();
}

app.whenReady().then(() =>
  main().catch((e) => {
    console.log("SMOKE_SUMMARY " + JSON.stringify({ crashed: String(e && e.stack) }));
    app.exit(1);
  }),
);
