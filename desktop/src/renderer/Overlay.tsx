import { useEffect, useState } from "react";

// Altezza relativa di ogni puntino: quelli centrali reagiscono di più, come un'onda.
const SHAPE = [0.45, 0.8, 1, 0.9, 0.7, 0.4];

/** Mini-registratore: pillola nera con 6 puntini che seguono la voce (stile Superwhisper). */
export default function Overlay() {
  const [state, setState] = useState<string>("idle");
  const [level, setLevel] = useState(0);

  useEffect(() => {
    const offs = [
      window.voiceflow.on("overlay:state", (s) => setState(String(s))),
      window.voiceflow.on("hotkey:down", () => setState("recording")),
      window.voiceflow.on("hotkey:up", () => setState("processing")),
      window.voiceflow.on("overlay:level", (v) => setLevel(Number(v) || 0)),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  if (state === "idle" || state === "hidden") return null;
  const recording = state === "recording";

  return (
    <div className="flex h-screen items-end justify-center bg-transparent pb-2">
      <div
        role="status"
        aria-label={recording ? "Registrazione in corso" : "Trascrizione in corso"}
        className="flex h-10 items-center gap-[3px] rounded-full border border-white/25 bg-black px-5 shadow-[0_8px_24px_rgba(0,0,0,0.5)]"
      >
        {SHAPE.map((k, i) =>
          recording ? (
            <span
              key={i}
              className="w-[3px] rounded-full bg-white transition-[height] duration-75"
              style={{ height: `${3 + Math.min(1, level * 3) * k * 18}px` }}
            />
          ) : (
            <span
              key={i}
              className="h-[3px] w-[3px] animate-pulse rounded-full bg-[#ffd60a]"
              style={{ animationDelay: `${i * 120}ms` }}
            />
          ),
        )}
      </div>
    </div>
  );
}
