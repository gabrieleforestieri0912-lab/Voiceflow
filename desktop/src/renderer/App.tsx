import { useEffect, useState, useCallback, useRef } from "react";
import { createCapture, listAudioInputs } from "../services/audio/capture";
import { transcribeAudio } from "../services/transcription/client";
import { MODES, applyMode, type ModeId } from "../services/modes";
import type { AppSettings } from "../services/storage/settings";
import { UpdateSection } from "./UpdateSection";
import { VocabularySection, HistorySection } from "./Library";

type Status = "idle" | "recording" | "processing" | "error";

// Sessione push-to-talk: sopravvive al fatto che getUserMedia/start() siano async.
// Il tasto può essere rilasciato mentre il microfono non è ancora pronto: in quel caso
// stopRequested resta true e la sessione viene finalizzata appena start() completa.
type CaptureHandle = Awaited<ReturnType<typeof createCapture>>;
type Session = {
  handle: CaptureHandle | null;
  stopRequested: boolean;
  finished: boolean;
};

// Tasto premuto nel campo scorciatoia → "Ctrl+Shift+D". null finché si tengono solo i modificatori.
function comboFromEvent(e: React.KeyboardEvent): string | null {
  const key = e.code === "Space" ? "Space" : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3) : /^Digit\d$/.test(e.code) ? e.code.slice(5) : /^F\d+$/.test(e.code) ? e.code : null;
  if (!key) return null;
  return [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win", key].filter(Boolean).join("+");
}

// Livello del microfono (0–1) inviato all'overlay ~16 volte al secondo. Ritorna la funzione di stop.
function startLevelMeter(stream: MediaStream | null): () => void {
  try {
    if (!stream) return () => {};
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      window.voiceflow.send("renderer:level", Math.sqrt(sum / buf.length));
    }, 60);
    return () => {
      clearInterval(timer);
      void ctx.close();
      window.voiceflow.send("renderer:level", 0);
    };
  } catch {
    return () => {}; // senza Web Audio l'overlay resta con i puntini fermi
  }
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [status, setStatus] = useState<Status>("idle");
  const [lastText, setLastText] = useState<string>("");
  const [error, setError] = useState<string>("");
  const [hotkeyError, setHotkeyError] = useState<string>("");
  const [version, setVersion] = useState<string>("");
  const sessionRef = useRef<Session | null>(null);
  const stopMeterRef = useRef<(() => void) | null>(null);

  const loadSettings = useCallback(async () => {
    const s = (await window.voiceflow.invoke("settings:get")) as AppSettings;
    setSettings(s);
    return s;
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      await navigator.mediaDevices.getUserMedia({ audio: true }).then((st) => {
        st.getTracks().forEach((t) => t.stop());
      }).catch(() => {});
    } catch {
      // ignore
    }
    const list = await listAudioInputs();
    setDevices(list);
  }, []);

  useEffect(() => {
    loadSettings();
    refreshDevices();
    window.voiceflow.invoke("app:getVersion").then((v) => setVersion(String(v ?? ""))).catch(() => {});
    navigator.mediaDevices.addEventListener?.("devicechange", refreshDevices);
    return () => navigator.mediaDevices.removeEventListener?.("devicechange", refreshDevices as never);
  }, [loadSettings, refreshDevices]);

  const updateSetting = useCallback(async (key: keyof AppSettings, value: unknown) => {
    const updated = (await window.voiceflow.invoke("settings:set", key, value)) as AppSettings;
    setSettings(updated);
  }, []);

  const finishSession = useCallback(
    async (session: Session) => {
      if (session.finished) return;
      session.finished = true;
      if (sessionRef.current === session) sessionRef.current = null;

      const handle = session.handle;
      stopMeterRef.current?.();
      setStatus("processing");
      window.voiceflow.send("renderer:recording-state", "processing");
      try {
        const blob = handle ? await handle.stop() : null;
        handle?.dispose();
        if (!blob) {
          setStatus("error");
          setError("Nessun audio catturato. Tieni premuto la hotkey mentre parli.");
          return;
        }
        const s = settings ?? (await loadSettings());
        const vocab = s.vocabulary ?? [];
        const res = await transcribeAudio(blob, s.language, vocab.map((v) => v.term));
        if ("error" in res) {
          setStatus("error");
          setError(res.error);
          return;
        }
        const replacements = vocab.filter((v) => v.replace).map((v) => ({ from: v.term, to: v.replace as string }));
        const text = applyMode(res.text, s.mode ?? "pulito", replacements);
        setLastText(text);
        const inj = (await window.voiceflow.invoke("input:injectText", text)) as { ok: boolean; error?: string };
        void loadSettings(); // il main ha aggiunto il testo allo storico
        if (!inj.ok) {
          setStatus("error");
          setError(inj.error ?? "Iniezione fallita — testo copiato in clipboard, incolla con Ctrl+V.");
        } else {
          setStatus("idle");
        }
      } catch (e) {
        handle?.dispose();
        setStatus("error");
        setError((e as Error).message);
      } finally {
        window.voiceflow.send("renderer:recording-state", "idle");
      }
    },
    [settings, loadSettings],
  );

  useEffect(() => {
    const offDown = window.voiceflow.on("hotkey:down", () => {
      const stale = sessionRef.current;
      stopMeterRef.current?.();
      if (stale) {
        stale.finished = true;
        stale.handle?.dispose();
        sessionRef.current = null;
      }

      const session: Session = { handle: null, stopRequested: false, finished: false };
      sessionRef.current = session;
      setError("");
      setStatus("recording");
      window.voiceflow.send("renderer:recording-state", "recording");

      void (async () => {
        try {
          const s = settings ?? (await loadSettings());
          const handle = await createCapture(s.audioDeviceId);
          await handle.start();
          if (session.finished) {
            handle.dispose();
            return;
          }
          session.handle = handle;
          stopMeterRef.current = startLevelMeter(handle.getStream());
          if (session.stopRequested) await finishSession(session);
        } catch (e) {
          session.finished = true;
          if (sessionRef.current === session) sessionRef.current = null;
          setStatus("error");
          setError((e as Error).message);
          window.voiceflow.send("renderer:recording-state", "idle");
        }
      })();
    });

    const offUp = window.voiceflow.on("hotkey:up", () => {
      const session = sessionRef.current;
      if (!session) {
        setStatus("idle");
        window.voiceflow.send("renderer:recording-state", "idle");
        return;
      }
      session.stopRequested = true;
      if (session.handle) void finishSession(session);
    });

    const offCancel = window.voiceflow.on("hotkey:cancel", () => {
      const session = sessionRef.current;
      stopMeterRef.current?.();
      if (session) {
        session.finished = true;
        session.handle?.dispose();
        sessionRef.current = null;
      }
      setStatus("idle");
      window.voiceflow.send("renderer:recording-state", "idle");
    });

    return () => {
      offDown();
      offUp();
      offCancel();
    };
  }, [settings, loadSettings, finishSession]);

  if (!settings) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-100">
        <p className="text-sm text-zinc-400">Caricamento impostazioni…</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <div className="mx-auto max-w-2xl p-6">
        <header className="mb-6 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">VoiceFlow</h1>
            <p className="mt-1 text-sm text-zinc-400">
              Tieni premuto <kbd className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-xs text-zinc-200">{settings.hotkey}</kbd>{" "}
              per dettare in qualsiasi app → rilascia per incollare.
            </p>
          </div>
          <div className="shrink-0 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
            v{version || "0.1.0"} · Windows
          </div>
        </header>

        <div
          className={[
            "mb-6 rounded-2xl border p-4",
            status === "recording"
              ? "border-red-500/30 bg-red-500/10"
              : status === "processing"
                ? "border-amber-500/30 bg-amber-500/10"
                : status === "error"
                  ? "border-red-500/40 bg-red-950/40"
                  : "border-zinc-800 bg-zinc-900/60",
          ].join(" ")}
        >
          <div className="flex items-center gap-3">
            <span
              className={[
                "h-2.5 w-2.5 rounded-full",
                status === "recording"
                  ? "animate-pulse bg-red-500"
                  : status === "processing"
                    ? "animate-pulse bg-amber-400"
                    : status === "error"
                      ? "bg-red-500"
                      : "bg-emerald-500",
              ].join(" ")}
            />
            <span className="text-sm font-medium">
              {status === "recording"
                ? "Registrazione… tieni premuto e parla"
                : status === "processing"
                  ? "Trascrizione in corso…"
                  : status === "error"
                    ? "Errore"
                    : "Pronto — premi e tieni premuto la hotkey"}
            </span>
            <span className="ml-auto text-xs text-zinc-500">
              {status === "idle" ? "icona nel system tray · chiudi finestra per restare in background" : ""}
            </span>
          </div>
          {error ? <p className="mt-2 text-sm text-red-300">{error}</p> : null}
          {lastText ? (
            <div className="mt-3 rounded-xl bg-zinc-950 p-3">
              <p className="text-xs font-medium uppercase tracking-widest text-zinc-500">Ultima trascrizione</p>
              <p className="mt-1 text-sm leading-6 text-zinc-200">{lastText}</p>
              <p className="mt-2 text-xs text-zinc-500">Incollata nell&apos;app attiva. Se l&apos;app non ha accettato Ctrl+V, incolla manualmente con Ctrl+V (è in clipboard).</p>
            </div>
          ) : null}
        </div>

        <section className="space-y-5 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
          <h2 className="text-sm font-semibold uppercase tracking-widest text-zinc-400">Impostazioni</h2>

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Microfono</span>
            <select
              value={settings.audioDeviceId ?? ""}
              onChange={(e) => updateSetting("audioDeviceId", e.target.value || null)}
              className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              <option value="">Predefinito di sistema</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Microfono ${d.deviceId.slice(0, 8)}`}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-zinc-500">
              Se il microfono non compare, consenti l&apos;accesso in Impostazioni di Windows → Privacy → Microfono, poi premi Aggiorna.
            </span>
            <button
              type="button"
              onClick={refreshDevices}
              className="mt-2 rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1 text-xs text-zinc-300 hover:bg-zinc-900"
            >
              Aggiorna elenco
            </button>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Scorciatoia</span>
            <input
              readOnly
              value={settings.hotkey}
              aria-label="Scorciatoia: clicca e premi la combinazione"
              onKeyDown={async (e) => {
                const combo = comboFromEvent(e);
                if (!combo) return;
                e.preventDefault();
                const updated = (await window.voiceflow.invoke("settings:set", "hotkey", combo)) as AppSettings;
                setSettings(updated);
                setHotkeyError(updated.hotkey === combo ? "" : `${combo} non è valida: usa Ctrl, Alt, Shift o Win più una lettera, un numero, Spazio o un tasto F.`);
              }}
              className="mt-1 w-full cursor-pointer rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-zinc-500 focus:outline-none"
            />
            {hotkeyError ? <span className="mt-1 block text-xs text-red-300">{hotkeyError}</span> : null}
            <span className="mt-1 block text-xs text-zinc-500">
              Clicca il campo e premi la nuova combinazione (es. Ctrl+Shift+D). Esc annulla la registrazione con &laquo;premi per iniziare&raquo; o con scorciatoie senza Ctrl: tenendo premuto Ctrl, Windows lo legge come Ctrl+Esc e apre il menu Start.
            </span>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Come usare la scorciatoia</span>
            <select
              value={settings.hotkeyMode ?? "hold"}
              onChange={(e) => updateSetting("hotkeyMode", e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              <option value="hold">Tieni premuto per dettare, rilascia per incollare</option>
              <option value="toggle">Premi per iniziare, premi di nuovo per incollare</option>
            </select>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Lingua trascrizione</span>
            <select
              value={settings.language}
              onChange={(e) => updateSetting("language", e.target.value)}
              className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              <option value="auto">Auto (Whisper)</option>
              <option value="it">Italiano</option>
              <option value="en">English</option>
            </select>
          </label>

          <label className="block">
            <span className="text-sm font-medium text-zinc-200">Modalità di scrittura</span>
            <select
              value={settings.mode ?? "pulito"}
              onChange={(e) => updateSetting("mode", e.target.value as ModeId)}
              className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-zinc-500">
              {MODES.find((m) => m.id === (settings.mode ?? "pulito"))?.desc} Puoi dettare &laquo;virgola&raquo;, &laquo;punto&raquo;, &laquo;a capo&raquo;.
            </span>
          </label>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3">
            <span className="text-sm font-medium text-zinc-200">Avvio automatico all&apos;accesso</span>
            <input
              type="checkbox"
              checked={settings.autoLaunch}
              onChange={(e) => updateSetting("autoLaunch", e.target.checked)}
              className="h-4 w-4 accent-white"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3">
            <span className="text-sm font-medium text-zinc-200">Avvia minimizzata (solo tray)</span>
            <input
              type="checkbox"
              checked={settings.launchMinimized}
              onChange={(e) => updateSetting("launchMinimized", e.target.checked)}
              className="h-4 w-4 accent-white"
            />
          </label>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-zinc-950 p-3">
            <span className="text-xs leading-5 text-zinc-400">
              Vuoi rifare il tour iniziale? Lo ritrovi in <strong className="text-zinc-200">Tray → Rifai tutorial</strong>.
            </span>
            <button
              type="button"
              onClick={async () => {
                try {
                  await window.voiceflow.invoke("onboarding:reset");
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
              className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-100"
            >
              Rifai tutorial
            </button>
          </div>

          {settings.onboarding_completed === false && (
            <div className="rounded-xl border border-amber-500/20 bg-amber-950/20 px-3 py-2 text-xs leading-5 text-amber-200/90">
              Onboarding non completato — l&apos;app mostra il tutorial al prossimo avvio. Completalo dal tray (Rifai tutorial) o chiudi questa
              finestra per restare in background.
            </div>
          )}

          <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">Diagnostica (Giorno 5)</p>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              Log locale + invio manuale — niente Sentry di default. I pulsanti sotto simulano un crash main/renderer e verificano che finisca in{" "}
              <code className="rounded bg-zinc-900 px-1 py-0.5">%APPDATA%/VoiceFlow/logs/voiceflow-crash.log</code> senza inviare contenuto dettato.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const r = (await window.voiceflow.invoke("crash:simulateMain")) as { ts: string; message: string };
                  setError(`Crash main simulato @ ${r.ts} — controlla Diagnostica sotto.`);
                  setStatus("error");
                }}
                className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                Simula crash main
              </button>
              <button
                type="button"
                onClick={async () => {
                  const r = (await window.voiceflow.invoke("crash:simulateRenderer")) as { ts: string; message: string };
                  setError(`Crash renderer simulato @ ${r.ts} — controlla log.`);
                  setStatus("error");
                }}
                className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
              >
                Simula crash renderer
              </button>
              <button
                type="button"
                onClick={async () => {
                  const d = (await window.voiceflow.invoke("diagnostics:get")) as {
                    crashTail: string;
                    analytics: unknown;
                    crashLogPath: string;
                  };
                  setLastText(`Diagnostica — log: ${d.crashLogPath}\n\n${d.crashTail}\n\nAnalytics: ${JSON.stringify(d.analytics, null, 2)}`);
                  setStatus("idle");
                  setError("");
                }}
                className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-100"
              >
                Mostra diagnostica
              </button>
            </div>
          </div>
        </section>

        <VocabularySection
          entries={settings.vocabulary ?? []}
          onChange={(v) => updateSetting("vocabulary", v)}
        />

        <HistorySection
          entries={settings.history ?? []}
          enabled={settings.saveHistory ?? true}
          onClear={() => updateSetting("history", [])}
          onToggle={(on) => updateSetting("saveHistory", on)}
        />

        <UpdateSection />

        <footer className="mt-6 text-xs text-zinc-500">
          <p>
            Trascrizione: cloud Whisper via Supabase Edge Function (nessuna chiave nel bundle). Audio non salvato. Vedi{" "}
            <code className="rounded bg-zinc-900 px-1 py-0.5">docs/scope.md</code> §5.
          </p>
        </footer>
      </div>
    </div>
  );
}
