import { useEffect, useState, useCallback, useRef } from "react";
import { createCapture, listAudioInputs } from "../services/audio/capture";
import { transcribeAudio } from "../services/transcription/client";
import { MODES, applyMode, type ModeId } from "../services/modes";
import type { AppSettings } from "../services/storage/settings";
import { UpdateSection } from "./UpdateSection";
import { VocabularySection, HistorySection } from "./Library";
import { MeetingsSection } from "./Meetings";
import { playCue } from "./sounds";
import { NAV, Icon, Panel, Row, Keycaps, Toggle, selectCls, buttonCls, type Page } from "./ui";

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
function startLevelMeter(stream: MediaStream | null, onLevel: (level: number) => void): () => void {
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
      const level = Math.sqrt(sum / buf.length);
      window.voiceflow.send("renderer:level", level);
      onLevel(level);
    }, 60);
    return () => {
      clearInterval(timer);
      void ctx.close();
      window.voiceflow.send("renderer:level", 0);
      onLevel(0);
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
  const [level, setLevel] = useState(0);
  const [page, setPage] = useState<Page>("home");
  const [diag, setDiag] = useState("");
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
      if (settings?.sounds !== false) playCue("stop");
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
          if (s.sounds !== false) playCue("start");
          stopMeterRef.current = startLevelMeter(handle.getStream(), setLevel);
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
        if (settings?.sounds !== false) playCue("cancel");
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
      <div className="flex min-h-screen items-center justify-center bg-zinc-900 text-zinc-100">
        <p className="text-sm text-zinc-400">Caricamento impostazioni…</p>
      </div>
    );
  }

  const history = settings.history ?? [];
  const words = history.reduce((n, h) => n + h.text.split(/\s+/).filter(Boolean).length, 0);
  const mode = MODES.find((m) => m.id === (settings.mode ?? "pulito"));
  const micLabel = devices.find((d) => d.deviceId === settings.audioDeviceId)?.label || "Predefinito di sistema";
  const toggle = settings.hotkeyMode === "toggle";
  const listening = status === "recording";

  const statusLine =
    status === "recording"
      ? toggle
        ? "Ti ascolto. Premi di nuovo la scorciatoia per incollare."
        : "Ti ascolto. Rilascia per incollare."
      : status === "processing"
        ? "Trascrivo…"
        : status === "error"
          ? "Non è andata"
          : toggle
            ? "Pronto. Premi la scorciatoia in qualsiasi app, parla, poi premila di nuovo."
            : "Pronto. Tieni premuta la scorciatoia in qualsiasi app e parla.";

  const home = (
    <>
      <section
        aria-live="polite"
        className={[
          "rounded-2xl p-6 transition-colors duration-150",
          listening ? "bg-zinc-800 ring-1 ring-[#ffd60a]/50" : "bg-zinc-800/70",
        ].join(" ")}
      >
        <div className="flex flex-wrap items-center gap-5">
          <Keycaps combo={settings.hotkey} lit={listening} size="lg" />
          {listening ? (
            <span className="flex h-12 items-center gap-[4px]" aria-hidden>
              {[0.45, 0.8, 1, 0.9, 0.7, 0.4].map((k, i) => (
                <span key={i} className="w-[4px] rounded-full bg-[#ffd60a] transition-[height] duration-75" style={{ height: `${4 + Math.min(1, level * 3) * k * 32}px` }} />
              ))}
            </span>
          ) : null}
        </div>
        <p className="mt-5 text-[15px] text-zinc-100">{statusLine}</p>
        {error ? <p className="mt-1 text-[13px] leading-5 text-red-300">{error}</p> : null}

        <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-white/[0.06] pt-4 text-[13px]">
          <div className="min-w-0">
            <dt className="text-zinc-400">Microfono</dt>
            <dd className="mt-0.5 truncate text-zinc-100" title={micLabel}>{micLabel}</dd>
          </div>
          <div>
            <dt className="text-zinc-400">Modalità</dt>
            <dd className="mt-0.5 text-zinc-100">{mode?.label}</dd>
          </div>
          <div>
            <dt className="text-zinc-400">Parole dettate</dt>
            <dd className="mt-0.5 tabular-nums text-zinc-100">{words.toLocaleString("it-IT")}</dd>
          </div>
        </dl>
      </section>

      <div className="mt-8 flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold text-zinc-100">Dettature recenti</h2>
        {history.length > 3 ? (
          <button type="button" onClick={() => setPage("storico")} className="text-[13px] text-zinc-400 hover:text-zinc-100">
            Vedi tutte
          </button>
        ) : null}
      </div>
      {history.length ? (
        <ul className="mt-3 space-y-2">
          {history.slice(0, 3).map((h) => (
            <li key={h.at} className="rounded-xl bg-zinc-800/70 px-4 py-3">
              <p className="line-clamp-2 text-[14px] leading-6 text-zinc-100">{h.text}</p>
              <p className="mt-1 text-[12px] text-zinc-400">{timeAgo(h.at)}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-[14px] text-zinc-400">
          {settings.saveHistory === false
            ? "Lo storico è spento: le dettature non vengono salvate."
            : "Qui compaiono le tue dettature. Prova ora: apri una chat o un documento e usa la scorciatoia."}
        </p>
      )}
      {lastText && !history.length ? (
        <p className="mt-3 rounded-xl bg-zinc-800/70 px-4 py-3 text-[14px] leading-6 text-zinc-100">{lastText}</p>
      ) : null}
    </>
  );

  const pages: Record<Page, { title: string; intro?: string; body: React.ReactNode }> = {
    home: { title: "Home", body: home },
    dettatura: {
      title: "Dettatura",
      intro: "Come VoiceFlow trasforma la voce in testo prima di incollarlo.",
      body: (
        <Panel>
          <Row label="Lingua" hint="Automatica riconosce da sola italiano e inglese.">
            <select aria-label="Lingua" value={settings.language} onChange={(e) => updateSetting("language", e.target.value)} className={selectCls}>
              <option value="auto">Automatica</option>
              <option value="it">Italiano</option>
              <option value="en">Inglese</option>
            </select>
          </Row>
          <Row label="Modalità di scrittura" hint={<>{mode?.desc} Puoi dettare &laquo;virgola&raquo;, &laquo;punto&raquo;, &laquo;a capo&raquo;.</>}>
            <select aria-label="Modalità di scrittura" value={settings.mode ?? "pulito"} onChange={(e) => updateSetting("mode", e.target.value as ModeId)} className={selectCls}>
              {MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </Row>
        </Panel>
      ),
    },
    riunioni: {
      title: "Riunioni",
      intro: "Registra una riunione o una lezione e ritrova il testo qui.",
      body: <MeetingsSection settings={settings} onSave={(m) => updateSetting("meetings", m)} />,
    },
    modelli: {
      title: "Modelli",
      intro: "Il modello che trasforma la tua voce in testo. Gira nel cloud: l'audio non viene salvato.",
      body: (
        <div role="radiogroup" aria-label="Modello di trascrizione" className="divide-y divide-white/[0.06] overflow-hidden rounded-xl bg-zinc-800/70">
          {MODELS_INFO.map((m) => {
            const on = (settings.model ?? "whisper-1") === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => updateSetting("model", m.id)}
                className="flex w-full items-center gap-4 px-4 py-3.5 text-left hover:bg-white/[0.03] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-zinc-300"
              >
                <span className={["grid h-4 w-4 shrink-0 place-items-center rounded-full border", on ? "border-zinc-100" : "border-zinc-500"].join(" ")}>
                  {on ? <span className="h-2 w-2 rounded-full bg-zinc-100" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] text-zinc-100">{m.name}</span>
                  <span className="mt-0.5 block text-[13px] leading-5 text-zinc-400">{m.desc}</span>
                </span>
                <span className="shrink-0 text-[12px] text-zinc-400">{m.tag}</span>
              </button>
            );
          })}
        </div>
      ),
    },
    suoni: {
      title: "Suoni",
      body: (
        <Panel>
          <Row label="Suono a inizio e fine dettatura" hint="Due note brevi: salgono quando inizi a parlare, scendono quando VoiceFlow incolla.">
            <Toggle label="Suono a inizio e fine dettatura" checked={settings.sounds ?? true} onChange={(v) => updateSetting("sounds", v)} />
          </Row>
          <Row label="Ascolta i suoni">
            <div className="flex gap-2">
              <button type="button" className={buttonCls} onClick={() => playCue("start")}>Inizio</button>
              <button type="button" className={buttonCls} onClick={() => playCue("stop")}>Fine</button>
              <button type="button" className={buttonCls} onClick={() => playCue("cancel")}>Annulla</button>
            </div>
          </Row>
        </Panel>
      ),
    },
    vocabolario: {
      title: "Vocabolario",
      intro: "Nomi e termini da riconoscere meglio, e parole da sostituire mentre detti.",
      body: <VocabularySection entries={settings.vocabulary ?? []} onChange={(v) => updateSetting("vocabulary", v)} />,
    },
    storico: {
      title: "Storico",
      body: (
        <HistorySection
          entries={history}
          enabled={settings.saveHistory ?? true}
          onClear={() => updateSetting("history", [])}
          onToggle={(on) => updateSetting("saveHistory", on)}
        />
      ),
    },
    scorciatoie: {
      title: "Scorciatoie",
      body: (
        <Panel>
          <Row
            label="Detta"
            hint={
              hotkeyError ? (
                <span className="text-red-300">{hotkeyError}</span>
              ) : (
                "Clicca il campo e premi la nuova combinazione, per esempio Ctrl+Shift+D."
              )
            }
          >
            <input
              readOnly
              value={settings.hotkey.replace("Space", "Spazio")}
              aria-label="Scorciatoia: clicca e premi la combinazione"
              onKeyDown={async (e) => {
                const combo = comboFromEvent(e);
                if (!combo) return;
                e.preventDefault();
                const updated = (await window.voiceflow.invoke("settings:set", "hotkey", combo)) as AppSettings;
                setSettings(updated);
                setHotkeyError(updated.hotkey === combo ? "" : `${combo} non è valida: usa Ctrl, Alt, Shift o Win più una lettera, un numero, Spazio o un tasto F.`);
              }}
              className="w-44 cursor-pointer rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-center text-[13px] font-semibold text-zinc-100 focus-visible:border-[#ffd60a] focus-visible:outline-none"
            />
          </Row>
          <Row label="Come si usa" hint={toggle ? "Premi una volta per iniziare e di nuovo per incollare." : "Tieni premuto mentre parli, rilascia per incollare."}>
            <select aria-label="Come si usa la scorciatoia" value={settings.hotkeyMode ?? "hold"} onChange={(e) => updateSetting("hotkeyMode", e.target.value)} className={selectCls}>
              <option value="hold">Tieni premuto</option>
              <option value="toggle">Premi per iniziare</option>
            </select>
          </Row>
          <Row
            label="Annulla"
            hint="Esc annulla la dettatura senza incollare. Con Tieni premuto e una scorciatoia con Ctrl non funziona: Windows legge Ctrl+Esc e apre il menu Start."
          >
            <Keycaps combo="Esc" />
          </Row>
        </Panel>
      ),
    },
    generali: {
      title: "Generali",
      body: (
        <div className="space-y-6">
          <Panel>
            <Row label="Microfono" hint="Non lo trovi? Consenti l'accesso in Impostazioni di Windows › Privacy › Microfono, poi aggiorna l'elenco.">
              <div className="flex items-center gap-2">
                <select aria-label="Microfono" value={settings.audioDeviceId ?? ""} onChange={(e) => updateSetting("audioDeviceId", e.target.value || null)} className={selectCls}>
                  <option value="">Predefinito di sistema</option>
                  {devices.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || `Microfono ${d.deviceId.slice(0, 8)}`}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={refreshDevices} className={buttonCls}>
                  Aggiorna
                </button>
              </div>
            </Row>
            <Row label="Avvia con Windows">
              <Toggle label="Avvia con Windows" checked={settings.autoLaunch} onChange={(v) => updateSetting("autoLaunch", v)} />
            </Row>
            <Row label="Avvia nascosta" hint="Parte solo con l'icona nell'area di notifica.">
              <Toggle label="Avvia nascosta" checked={settings.launchMinimized} onChange={(v) => updateSetting("launchMinimized", v)} />
            </Row>
            <Row label="Tutorial iniziale" hint="Ripercorri la configurazione guidata.">
              <button
                type="button"
                className={buttonCls}
                onClick={async () => {
                  try {
                    await window.voiceflow.invoke("onboarding:reset");
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                Rifai il tutorial
              </button>
            </Row>
          </Panel>

          <details className="group rounded-xl bg-zinc-800/40 px-4 py-3 text-[13px] text-zinc-400">
            <summary className="cursor-pointer text-zinc-300 marker:text-zinc-500">Diagnostica</summary>
            <p className="mt-2 leading-5">
              Gli errori finiscono in un file locale e non contengono il testo dettato. Nulla viene inviato senza che tu lo condivida.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={buttonCls}
                onClick={async () => {
                  const d = (await window.voiceflow.invoke("diagnostics:get")) as { crashTail: string; analytics: unknown; crashLogPath: string };
                  setDiag(`File: ${d.crashLogPath}\n\n${d.crashTail}\n\nEventi: ${JSON.stringify(d.analytics, null, 2)}`);
                }}
              >
                Mostra diagnostica
              </button>
              <button
                type="button"
                className={buttonCls}
                onClick={async () => {
                  const r = (await window.voiceflow.invoke("crash:simulateMain")) as { ts: string };
                  setDiag(`Errore di prova registrato alle ${r.ts}.`);
                }}
              >
                Registra un errore di prova
              </button>
            </div>
            {diag ? <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-950 p-3 text-[12px] text-zinc-300">{diag}</pre> : null}
          </details>
        </div>
      ),
    },
    aggiornamenti: { title: "Aggiornamenti", body: <UpdateSection /> },
  };

  const current = pages[page];

  return (
    <div className="flex h-screen bg-zinc-900 text-zinc-100">
      <nav aria-label="Sezioni" className="flex w-52 shrink-0 flex-col bg-zinc-950 px-3 pb-4 pt-5">
        <div className="mb-5 flex items-center gap-2.5 px-2">
          <img src="./voiceflow-mark.png" alt="" className="h-7 w-7 rounded-md" />
          <span className="text-[15px] font-semibold tracking-tight">VoiceFlow</span>
        </div>
        <ul className="space-y-0.5">
          {NAV.map((n) => {
            const active = n.id === page;
            return (
              <li key={n.id}>
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setPage(n.id)}
                  className={[
                    "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-[14px] transition-colors focus-visible:outline-2 focus-visible:outline-zinc-300",
                    active ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-100",
                  ].join(" ")}
                >
                  <Icon page={n.id} />
                  {n.label}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-auto px-2.5 text-[12px] text-zinc-500">Versione {version || "0.1.0"}</div>
      </nav>

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="max-w-[680px] px-10 pb-12 pt-8">
          <h1 className="text-[22px] font-semibold tracking-tight">{current.title}</h1>
          {current.intro ? <p className="mt-1 text-[14px] text-zinc-400">{current.intro}</p> : null}
          <div className="mt-6">{current.body}</div>
        </div>
      </main>
    </div>
  );
}

const MODELS_INFO = [
  { id: "whisper-1", name: "Whisper", desc: "Il modello classico di OpenAI. Affidabile con accenti e rumore di fondo.", tag: "Predefinito" },
  { id: "gpt-4o-mini-transcribe", name: "GPT-4o mini Transcribe", desc: "Più rapido a restituire il testo, buono per dettature brevi.", tag: "Veloce" },
  { id: "gpt-4o-transcribe", name: "GPT-4o Transcribe", desc: "Il più preciso con nomi propri, termini tecnici e frasi lunghe.", tag: "Preciso" },
] as const;

function timeAgo(iso: string): string {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "Adesso";
  if (min < 60) return `${min} min fa`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? "1 ora fa" : `${h} ore fa`;
  return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long" });
}
