import { useEffect, useRef, useState } from "react";
import type { AppSettings } from "../services/storage/settings";
import { transcribeAudio } from "../services/transcription/client";

type Meeting = AppSettings["meetings"][number];

// Ogni 5 minuti chiudiamo un file audio e lo trascriviamo: il servizio accetta al massimo 10 MB a richiesta.
const SEGMENT_MS = 5 * 60 * 1000;

function fmt(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m}:${String(s).padStart(2, "0")}`;
}

export function MeetingsSection({
  settings,
  onSave,
}: {
  settings: AppSettings;
  onSave: (next: Meeting[]) => void;
}) {
  const [phase, setPhase] = useState<"idle" | "recording" | "finishing">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [parts, setParts] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const run = useRef<{ stream: MediaStream; recorder: MediaRecorder | null; stopping: boolean; queue: Promise<void>; texts: string[]; startedAt: number } | null>(null);

  useEffect(() => {
    if (phase !== "recording") return;
    const id = setInterval(() => setElapsed(Math.round((Date.now() - (run.current?.startedAt ?? Date.now())) / 1000)), 1000);
    return () => clearInterval(id);
  }, [phase]);

  // Chiudere la finestra non ferma il microfono da solo.
  useEffect(() => () => run.current?.stream.getTracks().forEach((t) => t.stop()), []);

  const terms = (settings.vocabulary ?? []).map((v) => v.term);

  function recordSegment() {
    const r = run.current!;
    const chunks: BlobPart[] = [];
    const rec = new MediaRecorder(r.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 64000 });
    r.recorder = rec;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      const blob = new Blob(chunks, { type: "audio/webm" });
      r.queue = r.queue.then(async () => {
        if (blob.size < 1000) return;
        const res = await transcribeAudio(blob, settings.language, terms);
        r.texts.push("text" in res ? res.text : `[Parte non trascritta: ${res.error}]`);
        setParts([...r.texts]);
      });
      if (!r.stopping) recordSegment();
    };
    rec.start();
    setTimeout(() => rec.state === "recording" && rec.stop(), SEGMENT_MS);
  }

  async function start() {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: settings.audioDeviceId ? { deviceId: { exact: settings.audioDeviceId } } : true,
      });
      run.current = { stream, recorder: null, stopping: false, queue: Promise.resolve(), texts: [], startedAt: Date.now() };
      setParts([]);
      setElapsed(0);
      setPhase("recording");
      recordSegment();
    } catch (e) {
      setError(`Non riesco ad aprire il microfono: ${(e as Error).message}`);
    }
  }

  async function stop() {
    const r = run.current;
    if (!r) return;
    r.stopping = true;
    setPhase("finishing");
    const durationSec = Math.round((Date.now() - r.startedAt) / 1000);
    await new Promise<void>((res) => {
      if (!r.recorder || r.recorder.state === "inactive") return res();
      r.recorder.addEventListener("stop", () => res(), { once: true });
      r.recorder.stop();
    });
    r.stream.getTracks().forEach((t) => t.stop());
    await r.queue;
    run.current = null;
    setPhase("idle");
    const text = r.texts.join("\n\n").trim();
    if (!text) return setError("Non è stato trascritto nulla: la registrazione era vuota o troppo breve.");
    onSave([{ at: new Date(r.startedAt).toISOString(), durationSec, text }, ...(settings.meetings ?? [])].slice(0, 50));
  }

  const meetings = settings.meetings ?? [];

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-zinc-800/70 p-6">
        <div className="flex items-center gap-4">
          {phase === "idle" ? (
            <button type="button" onClick={start} className="rounded-lg bg-zinc-100 px-4 py-2 text-[14px] font-semibold text-zinc-900 hover:bg-white">
              Avvia registrazione
            </button>
          ) : (
            <button
              type="button"
              onClick={stop}
              disabled={phase === "finishing"}
              className="rounded-lg bg-[#ffd60a] px-4 py-2 text-[14px] font-semibold text-black disabled:opacity-60"
            >
              {phase === "finishing" ? "Trascrivo…" : "Ferma e trascrivi"}
            </button>
          )}
          {phase !== "idle" ? (
            <span className="flex items-center gap-2 text-[14px] tabular-nums text-zinc-100" aria-live="polite">
              <span className="h-2 w-2 rounded-full bg-red-500" aria-hidden />
              {fmt(elapsed)}
            </span>
          ) : null}
        </div>
        <p className="mt-4 text-[13px] leading-5 text-zinc-400">
          Registra dal microfono, anche per ore. Il testo arriva a blocchi di 5 minuti e la riunione viene salvata solo su questo PC.
          Per sentire anche gli altri in una chiamata, usa le casse invece delle cuffie.
        </p>
        {parts.length ? <p className="mt-4 whitespace-pre-wrap text-[14px] leading-6 text-zinc-100">{parts.join("\n\n")}</p> : null}
        {error ? <p className="mt-3 text-[13px] text-red-300">{error}</p> : null}
      </section>

      {meetings.length ? (
        <ul aria-label="Riunioni salvate: clicca una riunione per leggerla" className="divide-y divide-white/[0.06] overflow-hidden rounded-xl bg-zinc-800/70">
          {meetings.map((m) => (
            <li key={m.at} className="px-4 py-3">
              <details>
                <summary className="flex cursor-pointer list-none items-baseline gap-3">
                  <span className="text-[14px] text-zinc-100">
                    {new Date(m.at).toLocaleString("it-IT", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                  <span className="text-[13px] text-zinc-400">{Math.max(1, Math.round(m.durationSec / 60))} min</span>
                  <span className="ml-auto flex gap-1">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        void navigator.clipboard.writeText(m.text).then(() => setCopied(m.at));
                      }}
                      className="rounded-lg px-2.5 py-1 text-[12px] text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                    >
                      {copied === m.at ? "Copiato" : "Copia"}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        onSave(meetings.filter((x) => x.at !== m.at));
                      }}
                      className="rounded-lg px-2.5 py-1 text-[12px] text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                    >
                      Elimina
                    </button>
                  </span>
                </summary>
                <p className="mt-2 whitespace-pre-wrap text-[14px] leading-6 text-zinc-300">{m.text}</p>
              </details>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[14px] text-zinc-400">Nessuna riunione ancora.</p>
      )}
    </div>
  );
}
