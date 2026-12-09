#!/usr/bin/env node
/**
 * Harness QA auto-update — Giorno 6, Fase 3.
 *
 * Verifica il ciclo completo **senza pubblicare nulla**: serve una cartella di
 * release (`latest.yml` + installer) su HTTP localhost e lancia la build
 * installata con `VOICEFLOW_UPDATE_URL` puntato a quel feed (`generic`).
 *
 * Perché non usa GitHub Releases: l'harness deve girare offline, senza token e
 * senza creare release vere. Il codice di prodotto è lo stesso — cambia solo
 * l'origine del feed, cosa che electron-updater supporta nativamente.
 *
 * Uso:
 *   node scripts/update-e2e.mjs --feed release/0.1.1 --app release/0.1.0/win-unpacked/VoiceFlow.exe --expect 0.1.1
 *
 * Flag:
 *   --feed <dir>     cartella che contiene latest.yml + .exe    (obbligatorio)
 *   --app <exe>      eseguibile da aggiornare (build packaged)  (obbligatorio)
 *   --expect <ver>   versione attesa (default: letta da latest.yml)
 *   --timeout <s>    timeout complessivo (default 180)
 *   --auto-restart   a update pronto esegue davvero quitAndInstall (installa sul sistema!)
 *   --keep           non cancella la user-data dir temporanea a fine test
 */

import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const arg = (name, fallback = null) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const feedDir = path.resolve(arg("feed", ""));
const appPath = path.resolve(arg("app", ""));
const timeoutMs = Number(arg("timeout", "180")) * 1000;
const autoRestart = flag("auto-restart");
const keep = flag("keep");

if (!feedDir || !existsSync(feedDir)) {
  console.error(`✗ --feed non valido: ${feedDir || "(mancante)"}`);
  process.exit(2);
}
if (!appPath || !existsSync(appPath)) {
  console.error(`✗ --app non valido: ${appPath || "(mancante)"}`);
  process.exit(2);
}

const manifestPath = path.join(feedDir, "latest.yml");
if (!existsSync(manifestPath)) {
  console.error(`✗ Manca ${manifestPath} — la cartella feed deve contenere latest.yml (generato da electron-builder).`);
  process.exit(2);
}

/** Mini letto-YAML: a noi serve solo `version:` e `path:`. */
function readManifest(file) {
  const text = readFileSync(file, "utf8");
  const version = /^version:\s*(.+)$/m.exec(text)?.[1]?.trim().replace(/^["']|["']$/g, "");
  const file1 = /^path:\s*(.+)$/m.exec(text)?.[1]?.trim().replace(/^["']|["']$/g, "");
  return { version, file: file1, text };
}

const manifest = readManifest(manifestPath);
const expected = arg("expect", manifest.version);
if (!expected) {
  console.error("✗ Versione attesa non determinabile (manca --expect e `version:` in latest.yml).");
  process.exit(2);
}

const MIME = {
  ".yml": "text/yaml",
  ".yaml": "text/yaml",
  ".exe": "application/octet-stream",
  ".blockmap": "application/octet-stream",
  ".zip": "application/zip",
  ".json": "application/json",
};

const server = createServer(async (req, res) => {
  const rel = decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+/, "");
  const target = path.join(feedDir, rel);
  if (!target.startsWith(feedDir) || !existsSync(target)) {
    res.writeHead(404);
    res.end("not found");
    return;
  }
  const info = await stat(target);
  res.writeHead(200, {
    "Content-Type": MIME[path.extname(target).toLowerCase()] ?? "application/octet-stream",
    "Content-Length": info.size,
  });
  const { createReadStream } = await import("node:fs");
  createReadStream(target).pipe(res);
});

const port = await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", () => resolve(server.address().port));
});
const feedUrl = `http://127.0.0.1:${port}`;
let patchedAppUpdateYml = false;

const tmpRoot = await mkdtemp(path.join(os.tmpdir(), "voiceflow-update-e2e-"));
const userDataDir = path.join(tmpRoot, "userdata");
const logPath = path.join(tmpRoot, "update-status.log");
await mkdir(userDataDir, { recursive: true });
await writeFile(logPath, "", "utf8");

// Una build `--dir` non genera app-update.yml (electron-builder lo scrive solo per
// i target pubblicabili), ma electron-updater lo legge per il nome della cache:
// lo creiamo per la QA. Nella build NSIS installata il file esiste già.
const appUpdateYml = path.join(path.dirname(appPath), "resources", "app-update.yml");
if (!existsSync(appUpdateYml)) {
  await mkdir(path.dirname(appUpdateYml), { recursive: true });
  await writeFile(
    appUpdateYml,
    `provider: generic\nurl: ${feedUrl}\nupdaterCacheDirName: voiceflow-desktop-updater\n`,
    "utf8",
  );
  patchedAppUpdateYml = true;
}

console.log("── VoiceFlow · QA auto-update ───────────────────────────────");
console.log(`feed       : ${feedUrl}  (${feedDir})`);
console.log(`app         : ${appPath}`);
console.log(`attesa      : v${expected} (feed v${manifest.version}, asset ${manifest.file})`);
console.log(`user-data   : ${userDataDir}`);
console.log(`auto-restart: ${autoRestart ? "sì (installa davvero)" : "no (solo check + download)"}`);
if (patchedAppUpdateYml) console.log("app-update.yml: scritto in resources (build --dir, solo QA)");
console.log("─────────────────────────────────────────────────────────────");

const child = spawn(appPath, [`--user-data-dir=${userDataDir}`], {
  env: {
    ...process.env,
    VOICEFLOW_UPDATE_URL: feedUrl,
    VOICEFLOW_UPDATE_E2E_LOG: logPath,
    VOICEFLOW_UPDATE_FIRST_CHECK_MS: "2500",
    ...(autoRestart ? { VOICEFLOW_UPDATE_E2E_AUTO_RESTART: "1" } : {}),
  },
  stdio: "ignore",
  windowsHide: false,
  // Con --auto-restart l'app deve sopravvivere a questo script: chiude se stessa e lancia l'installer.
  detached: autoRestart,
});

let exited = false;
let exitCode = null;
child.on("exit", (code) => {
  exited = true;
  exitCode = code;
});

function killTree() {
  return new Promise((resolve) => {
    if (exited) return resolve();
    if (process.platform === "win32") {
      const k = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      k.on("exit", () => resolve());
    } else {
      child.kill("SIGKILL");
      resolve();
    }
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function readStatuses() {
  try {
    const text = await readFile(logPath, "utf8");
    return text
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter((s) => s?.state); // le righe {log} dell'updater non sono stati
  } catch {
    return [];
  }
}

const started = Date.now();
let statuses = [];
let failure = null;
let reached = null;

while (Date.now() - started < timeoutMs) {
  if (exited && exitCode !== 0) {
    failure = `L'app è terminata subito (exit ${exitCode}). Possibili cause: un'altra istanza in esecuzione, build non avviabile.`;
    break;
  }
  statuses = await readStatuses();
  reached = statuses.find((s) => s.state === "ready" || s.state === "up-to-date");
  if (reached) break;
  await sleep(700);
}

if (!reached && !failure) {
  failure = `Timeout: nessuno stato "ready"/"up-to-date" in ${timeoutMs / 1000}s.`;
}

// Diagnostica: dove è finito il pacchetto scaricato?
// electron-updater usa getAppCacheDir() → %LOCALAPPDATA%\<updaterCacheDirName>, ignorando
// --user-data-dir: cerchiamo sia lì sia accanto alla user-data temporanea.
const parent = path.dirname(userDataDir);
const cacheDirName =
  /updaterCacheDirName:\s*(.+)/.exec(existsSync(appUpdateYml) ? readFileSync(appUpdateYml, "utf8") : "")?.[1]?.trim() ??
  "voiceflow-desktop-updater";
const cacheRoots = [
  path.join(process.env.LOCALAPPDATA ?? os.homedir(), cacheDirName),
  path.join(parent, cacheDirName),
];
let pendingFiles = [];
for (const root of cacheRoots) {
  for (const sub of ["pending", "."]) {
    const dir = sub === "." ? root : path.join(root, sub);
    if (!existsSync(dir)) continue;
    try {
      for (const f of await readdir(dir)) {
        if (!f.toLowerCase().endsWith(".exe")) continue;
        const s = await stat(path.join(dir, f));
        pendingFiles.push(`${path.join(dir, f)} (${(s.size / 1048576).toFixed(2)} MB)`);
      }
    } catch {
      // best-effort
    }
  }
}

console.log("\nStati osservati:");
for (const s of statuses) {
  const extra = [s.pendingVersion ? `pending=v${s.pendingVersion}` : "", s.percent != null ? `${s.percent}%` : ""]
    .filter(Boolean)
    .join(" ");
  console.log(`  ${s.ts}  ${s.state.padEnd(11)} ${extra}${s.message ? `  ${s.message}` : ""}`);
}
console.log("\nPacchetto scaricato dall'updater:");
console.log(pendingFiles.length ? pendingFiles.map((f) => `  ${f}`).join("\n") : "  (nessuno trovato)");

if (!autoRestart) await killTree();
server.close();

let ok = false;
if (!failure && reached) {
  if (reached.state === "up-to-date") {
    failure = `L'app si considera già aggiornata: il feed v${manifest.version} non è stato visto come più recente.`;
  } else if (reached.pendingVersion && reached.pendingVersion !== expected) {
    failure = `Versione scaricata inattesa: v${reached.pendingVersion} invece di v${expected}.`;
  } else {
    ok = true;
  }
}

// --auto-restart: l'app chiama quitAndInstall 1,5 s dopo "ready". Verifica che l'installer
// abbia davvero sostituito l'eseguibile (versione file = versione attesa).
if (ok && autoRestart) {
  const fileVersion = () => {
    try {
      return execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Item '${appPath}').VersionInfo.ProductVersion`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    } catch {
      return ""; // eseguibile in sostituzione durante l'installazione
    }
  };
  let installed = "";
  const until = Date.now() + 120_000;
  while (Date.now() < until && !installed.startsWith(expected)) {
    await sleep(2000);
    installed = fileVersion();
  }
  if (installed.startsWith(expected)) {
    console.log(`
Installazione applicata: ${appPath} ora è v${installed}.`);
  } else {
    ok = false;
    failure = `Aggiornamento scaricato ma non applicato: l'eseguibile è ancora v${installed || "?"} dopo 120 s.`;
  }
}

if (!keep) {
  try {
    rmSync(tmpRoot, { recursive: true, force: true });
  } catch {
    // best-effort
  }
}

console.log("\n── Esito ────────────────────────────────────────────────────");
if (ok) {
  console.log(`✓ Ciclo verificato: v${expected} scaricata e pronta all'installazione (${Date.now() - started} ms).`);
  if (!autoRestart) {
    console.log("  Nota: l'installazione vera (quitAndInstall) non è stata eseguita. Rilancia con --auto-restart per chiudere il ciclo.");
  }
  process.exit(0);
}
console.error(`✗ Test fallito: ${failure}`);
console.error("  Suggerimento: rilancia con --keep per conservare la user-data dir e i log.");
process.exit(1);
