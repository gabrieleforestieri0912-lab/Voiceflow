/**
 * Hotkey globale push-to-talk via uiohook-napi.
 *
 * MVP: default "Ctrl+Space" (hold = registra, release = trascrivi).
 * Usa hook low-level non-bloccante: non interferisce con input normale tranne la hotkey target.
 *
 * Se uiohook-napi non è disponibile / prebuild fallisce, il modulo esporta un fallback che
 * logga e non registra (l'app resta usabile via click-to-toggle futuro).
 */

let active = false;
let downHandler: (() => void) | null = null;
let upHandler: (() => void) | null = null;
let cancelHandler: (() => void) | null = null;
let hotkeyString = "Ctrl+Space";

// Tasti premuti in questo momento (keycode uiohook) e stato della combinazione.
const pressed = new Set<number>();
let isHotkeyHeld = false;

// Lazy import per non rompere il cargimento se il nativo non è installato
let uIOhookRef: typeof import("uiohook-napi").uIOhook | null = null;
let UiohookKeyRef: typeof import("uiohook-napi").UiohookKey | null = null;
let hookStarted = false;
let lastHookError: string | null = null;

export function getLastHookError(): string | null {
  return lastHookError;
}

async function ensureHook() {
  if (uIOhookRef) return uIOhookRef;
  try {
    const mod = await import("uiohook-napi");
    uIOhookRef = mod.uIOhook;
    UiohookKeyRef = mod.UiohookKey;
    return uIOhookRef;
  } catch (err) {
    lastHookError = (err as Error).message;
    console.warn("[voiceflow] uiohook-napi non disponibile — hotkey globale disabilitata:", err);
    return null;
  }
}

const MODIFIERS: Record<string, "Ctrl" | "Alt" | "Shift" | "Meta"> = {
  ctrl: "Ctrl", control: "Ctrl", alt: "Alt", shift: "Shift", meta: "Meta", win: "Meta", cmd: "Meta",
};

/**
 * "Ctrl+Shift+D" → { mods: ["Ctrl","Shift"], key: "D" }. null se non valida.
 * Tasto principale: lettera, cifra, F1–F24 o Space. Serve almeno un modificatore
 * (tranne per i tasti F), altrimenti la dettatura partirebbe mentre scrivi.
 */
export function parseHotkey(hotkey: string): { mods: ("Ctrl" | "Alt" | "Shift" | "Meta")[]; key: string } | null {
  const parts = hotkey.split("+").map((p) => p.trim()).filter(Boolean);
  const mods = new Set<"Ctrl" | "Alt" | "Shift" | "Meta">();
  let key: string | null = null;
  for (const p of parts) {
    const m = MODIFIERS[p.toLowerCase()];
    if (m) mods.add(m);
    else if (key) return null;
    else key = /^space$/i.test(p) ? "Space" : p.toUpperCase();
  }
  if (!key || !/^([A-Z0-9]|F([1-9]|1\d|2[0-4])|SPACE)$/.test(key.toUpperCase())) return null;
  if (!mods.size && !/^F\d+$/.test(key)) return null;
  return { mods: [...mods], key };
}

export async function registerHotkey(
  hotkey: string,
  onDown: () => void,
  onUp: () => void,
  onCancel?: () => void,
): Promise<boolean> {
  hotkeyString = hotkey;
  downHandler = onDown;
  upHandler = onUp;
  cancelHandler = onCancel ?? null;

  const hook = await ensureHook();
  if (!hook || !UiohookKeyRef) {
    console.warn("[voiceflow] hotkey: hook non disponibile, registrato solo placeholder per", hotkey);
    active = false;
    return false;
  }

  const parsed = parseHotkey(hotkey) ?? parseHotkey("Ctrl+Space")!;
  if (!parseHotkey(hotkey)) console.warn(`[voiceflow] hotkey "${hotkey}" non valida: uso Ctrl+Space.`);
  const K = UiohookKeyRef as unknown as Record<string, number>;
  const mainKey = K[parsed.key];
  // Ogni modificatore vale sia a sinistra sia a destra (Ctrl o CtrlRight).
  const modDown = (m: string) => pressed.has(K[m]) || pressed.has(K[`${m}Right`]);
  const comboDown = () => pressed.has(mainKey) && parsed.mods.every(modDown);

  const onKeydown = (e: { keycode: number }) => {
    // Esc annulla la dettatura in corso (l'hook non blocca il tasto: le altre app lo ricevono comunque).
    if (e.keycode === UiohookKeyRef?.Escape) cancelHandler?.();
    pressed.add(e.keycode);
    if (!isHotkeyHeld && comboDown()) {
      isHotkeyHeld = true;
      downHandler?.();
    }
  };

  const onKeyup = (e: { keycode: number }) => {
    pressed.delete(e.keycode);
    if (isHotkeyHeld && !comboDown()) {
      isHotkeyHeld = false;
      upHandler?.();
    }
  };

  try {
    hook.off("keydown", onKeydown);
    hook.off("keyup", onKeyup);
  } catch {
    // ignore
  }

  hook.on("keydown", onKeydown);
  hook.on("keyup", onKeyup);

  if (!hookStarted) {
    try {
      hook.start();
      hookStarted = true;
    } catch (err) {
      lastHookError = (err as Error).message;
      console.error("[voiceflow] uIOhook.start() failed:", err);
      return false;
    }
  }

  active = true;
  console.log(`[voiceflow] hotkey registrata: ${hotkey} (push-to-talk: tieni premuto)`);
  return true;
}

export function unregisterHotkey(): void {
  if (!active || !uIOhookRef) {
    active = false;
    isHotkeyHeld = false;
    pressed.clear();
    return;
  }
  try {
    uIOhookRef.removeAllListeners("keydown");
    uIOhookRef.removeAllListeners("keyup");
  } catch (err) {
    console.warn("[voiceflow] unregisterHotkey error:", err);
  }
  active = false;
  isHotkeyHeld = false;
  pressed.clear();
}

export function isHotkeyActive(): boolean {
  return active;
}

/**
 * Ferma definitivamente l'hook low-level.
 */
export function stopHotkey(): void {
  unregisterHotkey();
  if (uIOhookRef && hookStarted) {
    try {
      uIOhookRef.stop();
    } catch (err) {
      console.warn("[voiceflow] uIOhook.stop() error:", err);
    }
    hookStarted = false;
  }
}

export function getHotkey(): string {
  return hotkeyString;
}

/**
 * Test diagnostico per Giorno 2 — verifica che l'hook tastiera globale funzioni
 * nell'ambiente reale. Rileva blocchi da antivirus/EDR o prebuild nativo mancante.
 */
export async function testHook(): Promise<{ ok: boolean; reason: string; canRetry: boolean }> {
  const hook = await ensureHook();
  if (!hook || !UiohookKeyRef) {
    const msg = lastHookError ?? "uiohook-napi non disponibile (prebuild nativo mancante o bloccato)";
    return {
      ok: false,
      reason: `${msg}. Possibili cause: antivirus/EDR che blocca moduli nativi, oppure installazione corrotta. Prova: 1) aggiungi VoiceFlow alla whitelist dell'antivirus, 2) reinstalla l'app, 3) usa il toggle Pausa/Riprendi dal tray per riattivare.`,
      canRetry: true,
    };
  }
  if (!hookStarted) {
    try {
      hook.start();
      hookStarted = true;
      active = true;
    } catch (err) {
      lastHookError = (err as Error).message;
      return {
        ok: false,
        reason: `Avvio hook fallito: ${(err as Error).message}. Se usi antivirus aziendale (CrowdStrike, SentinelOne, Defender for Endpoint), l'hook tastiera globale potrebbe essere bloccato da policy. Aggiungi VoiceFlow alle eccezioni o usa l'app dal tray con "Rifai tutorial" dopo aver sbloccato.`,
        canRetry: true,
      };
    }
  }
  if (!active) {
    return {
      ok: false,
      reason:
        "Hook installato ma non attivo. Premi Pausa/Riprendi dal tray per riattivarlo. Se resta inattivo, l'antivirus potrebbe impedirne l'esecuzione.",
      canRetry: true,
    };
  }
  return {
    ok: true,
    reason:
      "Hook globale attivo: tieni premuto Ctrl+Space — l'overlay deve apparire. Se non appare, verifica che nessun'altra app stia intercettando Ctrl+Space.",
    canRetry: false,
  };
}
