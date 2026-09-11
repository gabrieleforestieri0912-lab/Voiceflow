/** Probe ambiente: cosa possiamo davvero testare end-to-end qui. */
import { app, BrowserWindow, screen } from "electron";

app.whenReady().then(async () => {
  const out = { displays: 0, nut: null, uio: null, mic: null, userGesture: null };

  try {
    out.displays = screen.getAllDisplays().length;
  } catch (e) {
    out.displays = "err:" + e.message;
  }

  try {
    const mod = await import("@nut-tree-fork/nut-js");
    out.nut = { ok: true, hasKeyboard: !!mod.keyboard, hasKey: !!mod.Key, hasPressKey: typeof mod.keyboard?.pressKey };
  } catch (e) {
    out.nut = { ok: false, error: e.message };
  }

  try {
    const mod = await import("uiohook-napi");
    const h = mod.uIOhook;
    let started = false;
    try {
      h.start();
      started = true;
      h.stop();
    } catch (e) {
      started = "start-err:" + e.message;
    }
    out.uio = { ok: true, started, hasCtrl: mod.UiohookKey?.Ctrl, hasSpace: mod.UiohookKey?.Space };
  } catch (e) {
    out.uio = { ok: false, error: e.message };
  }

  const win = new BrowserWindow({ show: false, webPreferences: { contextIsolation: true } });
  await win.loadURL("data:text/html,<html><body>p</body></html>");
  try {
    out.mic = await win.webContents.executeJavaScript(`
      (async () => {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const inputs = devices.filter(d => d.kind === "audioinput");
        let gum = "not-tried";
        try {
          const st = await navigator.mediaDevices.getUserMedia({ audio: true });
          gum = "ok:" + st.getAudioTracks().length;
          st.getTracks().forEach(t => t.stop());
        } catch (e) { gum = "err:" + e.name + ":" + e.message; }
        return { inputs: inputs.length, labels: inputs.map(i => i.label), gum, hasRecorder: typeof MediaRecorder };
      })()
    `);
  } catch (e) {
    out.mic = "err:" + e.message;
  }

  console.log("ENV_PROBE " + JSON.stringify(out));
  app.exit(0);
});
