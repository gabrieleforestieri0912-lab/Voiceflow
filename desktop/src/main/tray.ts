import { Tray, Menu, app } from "electron";
import { loadTrayIcon } from "./icon.js";
import { getHotkey } from "./hotkey.js";
import type { UpdateStatus } from "./updater.js";

let trayRef: Tray | null = null;
let buildRef: (() => Menu) | null = null;

export function createTray(opts: {
  onShowSettings: () => void;
  onShowOnboarding: () => void;
  onToggleHotkey: () => void;
  onQuit: () => void;
  isHotkeyActive: () => boolean;
  /** Stato auto-update: mostra "Riavvia per aggiornare" solo quando è pronto. */
  getUpdateStatus: () => UpdateStatus;
  onCheckUpdates: () => void;
  onRestartForUpdate: () => void;
}): Tray {
  const tray = new Tray(loadTrayIcon());
  tray.setToolTip(`VoiceFlow — ${getHotkey()} per dettare`);

  const buildMenu = () => {
    const update = opts.getUpdateStatus();
    const items: Electron.MenuItemConstructorOptions[] = [
      { label: "VoiceFlow", enabled: false },
      { type: "separator" },
      { label: "Impostazioni…", click: opts.onShowSettings },
      { label: "Rifai tutorial", click: opts.onShowOnboarding },
      {
        label: opts.isHotkeyActive() ? "Pausa dettatura" : "Riprendi dettatura",
        click: () => {
          opts.onToggleHotkey();
          refreshTrayMenu();
        },
      },
      { type: "separator" },
    ];

    if (update.state === "ready") {
      items.push({
        label: `Riavvia per aggiornare a v${update.pendingVersion ?? ""}`.trim(),
        click: opts.onRestartForUpdate,
      });
    } else if (update.state === "downloading") {
      items.push({ label: `Aggiornamento in download… ${update.percent ?? 0}%`, enabled: false });
    } else if (update.state === "available") {
      items.push({ label: `Aggiornamento v${update.pendingVersion ?? ""} in download…`.trim(), enabled: false });
    } else if (update.state === "disabled") {
      items.push({ label: "Aggiornamenti automatici disattivati", enabled: false });
    }

    items.push({
      label: update.state === "checking" ? "Controllo aggiornamenti…" : "Controlla aggiornamenti",
      enabled: update.state !== "checking",
      click: opts.onCheckUpdates,
    });
    items.push({ type: "separator" });
    items.push({ label: `v${app.getVersion()}`, enabled: false });
    items.push({ label: "Esci", click: opts.onQuit });

    return Menu.buildFromTemplate(items);
  };

  buildRef = buildMenu;
  trayRef = tray;
  tray.setContextMenu(buildMenu());
  tray.on("click", () => opts.onShowSettings());
  tray.on("double-click", () => opts.onShowSettings());

  return tray;
}

const TRAY_STATES: Record<string, { file: string; tip: string }> = {
  recording: { file: "tray-recording.png", tip: "VoiceFlow — registrazione… (Esc per annullare)" },
  processing: { file: "tray-processing.png", tip: "VoiceFlow — trascrizione…" },
};

/** Icona e tooltip secondo lo stato della dettatura: pronta, registra, elabora. */
export function setTrayState(state: string): void {
  if (!trayRef || trayRef.isDestroyed()) return;
  const s = TRAY_STATES[state];
  trayRef.setImage(loadTrayIcon(s?.file));
  trayRef.setToolTip(s?.tip ?? `VoiceFlow — ${getHotkey()} per dettare`);
}

/** Ricostruisce il menu (dopo un cambio di stato update o pausa/riprendi). */
export function refreshTrayMenu(): void {
  if (!trayRef || !buildRef) return;
  try {
    trayRef.setContextMenu(buildRef());
  } catch {
    // tray già distrutto (quit in corso)
  }
}
