"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Mic, Plus, Trash2, X } from "lucide-react";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { MODES, applyMode, type ModeId, type VocabEntry } from "@/lib/modes";

// Web Speech API: non è nei tipi DOM di TypeScript.
type SpeechResultList = { length: number; [i: number]: { isFinal: boolean; 0: { transcript: string } } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: { resultIndex: number; results: SpeechResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type InstallPrompt = Event & { prompt: () => Promise<void> };
type HistoryItem = { at: number; raw: string; mode: ModeId; text: string };

const LANGS = [
  { id: "it-IT", label: "Italiano" },
  { id: "en-US", label: "English" },
  { id: "es-ES", label: "Español" },
  { id: "fr-FR", label: "Français" },
  { id: "de-DE", label: "Deutsch" },
];

const ERRORS: Record<string, string> = {
  "not-allowed": "Il microfono è bloccato. Consenti l'accesso dal lucchetto nella barra degli indirizzi e riprova.",
  "service-not-allowed": "Il microfono è bloccato. Consenti l'accesso dal lucchetto nella barra degli indirizzi e riprova.",
  "no-speech": "Non ho sentito nulla. Avvicinati al microfono e riprova.",
  "audio-capture": "Nessun microfono trovato. Collegane uno e riprova.",
  network: "Il riconoscimento vocale del browser ha bisogno della connessione. Controlla la rete e riprova.",
};

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

function useStored<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(fallback);
  const ready = useRef(false);
  useEffect(() => {
    setValue(load(key, fallback));
    ready.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (ready.current) localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue] as const;
}

export function Dictation() {
  const [mode, setMode] = useStored<ModeId>("vf.mode", "pulito");
  const [lang, setLang] = useStored("vf.lang", "it-IT");
  const [vocab, setVocab] = useStored<VocabEntry[]>("vf.vocab", []);
  const [history, setHistory] = useStored<HistoryItem[]>("vf.history", []);

  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [heard, setHeard] = useState("");
  const [raw, setRaw] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const [newFrom, setNewFrom] = useState("");
  const [newTo, setNewTo] = useState("");

  const recRef = useRef<Recognition | null>(null);
  const wantRef = useRef(false);
  const finalRef = useRef("");
  const settingsRef = useRef({ mode, vocab });
  settingsRef.current = { mode, vocab };

  const copy = useCallback(async (text: string) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Non riesco a copiare negli appunti: seleziona il testo e copialo a mano.");
    }
  }, []);

  const finish = useCallback(() => {
    const said = finalRef.current.trim();
    finalRef.current = "";
    setInterim("");
    setHeard("");
    setListening(false);
    if (!said) return;
    const { mode: m, vocab: v } = settingsRef.current;
    const text = applyMode(said, m, v);
    setRaw(said);
    setOutput(text);
    setHistory((h) => [{ at: Date.now(), raw: said, mode: m, text }, ...h].slice(0, 30));
    void copy(text);
  }, [copy, setHistory]);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Ctor) {
      setSupported(false);
      return;
    }
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let live = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalRef.current += ` ${r[0].transcript}`;
        else live += r[0].transcript;
      }
      setInterim(live);
      setHeard(finalRef.current);
    };
    rec.onerror = (e) => {
      if (e.error === "aborted") return;
      wantRef.current = false;
      setError(ERRORS[e.error] ?? `Dettatura interrotta (${e.error}). Riprova.`);
    };
    // Chrome chiude la sessione dopo una pausa: se l'utente sta ancora tenendo premuto, riparte.
    rec.onend = () => {
      if (wantRef.current) {
        try {
          rec.start();
          return;
        } catch {}
      }
      finish();
    };
    recRef.current = rec;
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallPrompt);
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", onInstall);
      wantRef.current = false;
      rec.onend = null;
      rec.stop();
    };
  }, [finish]);

  const start = useCallback(() => {
    const rec = recRef.current;
    if (!rec || wantRef.current) return;
    setError("");
    finalRef.current = "";
    rec.lang = lang;
    wantRef.current = true;
    try {
      rec.start();
      setListening(true);
    } catch {
      wantRef.current = false;
    }
  }, [lang]);

  const stop = useCallback(() => {
    if (!wantRef.current) return;
    wantRef.current = false;
    recRef.current?.stop();
  }, []);

  // Push-to-talk: tieni premuto Spazio (fuori dai campi di testo).
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && t.closest("input, textarea, select, button, [contenteditable]");
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e.target)) return;
      e.preventDefault();
      if (!e.repeat) start();
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e.target)) return;
      e.preventDefault();
      stop();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [start, stop]);

  const pickMode = (m: ModeId) => {
    setMode(m);
    const source = raw || output;
    if (!source) return;
    if (!raw) setRaw(output);
    setOutput(applyMode(source, m, vocab));
  };

  const addWord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFrom.trim() || !newTo.trim()) return;
    setVocab((v) => [...v.filter((x) => x.from.toLowerCase() !== newFrom.trim().toLowerCase()), { from: newFrom.trim(), to: newTo.trim() }]);
    setNewFrom("");
    setNewTo("");
  };

  const activeMode = MODES.find((m) => m.id === mode) ?? MODES[0];

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3">
          <Link href="/" className="flex items-center gap-2.5" aria-label="Voiceflow — torna al sito">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/voiceflow-icon.svg" alt="" width={28} height={28} className="h-7 w-7 rounded-[9px]" />
            <span className="text-[15px] font-semibold tracking-tight">Voiceflow</span>
          </Link>
          <div className="flex items-center gap-2">
            {install ? (
              <button
                type="button"
                onClick={async () => {
                  await install.prompt();
                  setInstall(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-surface2"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                Installa l&apos;app
              </button>
            ) : null}
            <ThemeToggle />
            <Link href="/download" className="rounded-full px-3 py-1.5 text-xs text-muted hover:text-foreground">
              App per Windows
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-8 px-5 py-6 lg:grid-cols-[1fr_300px] lg:py-10">
        <section aria-label="Dettatura" className="flex min-w-0 flex-col">
          <div role="radiogroup" aria-label="Modalità di scrittura" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={mode === m.id}
                onClick={() => pickMode(m.id)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm transition-colors ${
                  mode === m.id ? "bg-foreground text-background" : "text-muted hover:bg-surface2 hover:text-foreground"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-muted">{activeMode.desc}</p>

          <div className="relative mt-4 flex-1">
            <label htmlFor="vf-output" className="sr-only">
              Testo dettato
            </label>
            <textarea
              id="vf-output"
              value={listening ? `${heard.trim()} ${interim}`.trim() : output}
              readOnly={listening}
              onChange={(e) => {
                setOutput(e.target.value);
                setRaw("");
              }}
              placeholder={supported ? "Tieni premuto Spazio, o il pulsante qui sotto, e parla. Al rilascio il testo appare qui ed è già copiato." : "Scrivi o incolla un testo qui, poi scegli una modalità."}
              className={`h-full min-h-[280px] w-full resize-none rounded-2xl border bg-surface/60 p-5 text-lg leading-8 outline-none transition-colors placeholder:text-dim focus-visible:border-accent/60 ${
                listening ? "border-accent/60 text-muted" : "border-border"
              }`}
            />
          </div>

          {error ? (
            <p role="alert" className="mt-3 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-danger">
              {error}
            </p>
          ) : null}
          {!supported ? (
            <p className="mt-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-muted">
              Questo browser non supporta la dettatura. Apri la pagina con Chrome, Edge o Safari, oppure{" "}
              <Link href="/download" className="text-accent underline-offset-4 hover:underline">
                scarica l&apos;app per Windows
              </Link>
              . Le modalità funzionano anche sul testo che scrivi o incolli.
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!supported}
              onPointerDown={(e) => {
                e.preventDefault();
                start();
              }}
              onPointerUp={stop}
              onPointerLeave={stop}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
                  e.preventDefault();
                  if (listening) stop();
                  else start();
                }
              }}
              aria-pressed={listening}
              className={`inline-flex items-center gap-3 rounded-full py-3 pl-3 pr-6 text-base font-medium transition-colors disabled:opacity-40 ${
                listening ? "bg-accent text-background" : "bg-foreground text-background hover:bg-foreground/90"
              }`}
            >
              <span className={`relative flex h-9 w-9 items-center justify-center rounded-full ${listening ? "bg-background/15" : "bg-background/10"}`}>
                {listening ? <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-background/20" /> : null}
                <Mic className="h-4 w-4" aria-hidden />
              </span>
              {listening ? "Ti ascolto… rilascia per finire" : "Tieni premuto per parlare"}
            </button>
            <button
              type="button"
              onClick={() => copy(output)}
              disabled={!output}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2.5 text-sm hover:bg-surface2 disabled:opacity-40"
            >
              {copied ? <Check className="h-4 w-4 text-success" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              {copied ? "Copiato" : "Copia"}
            </button>
            <button
              type="button"
              onClick={() => {
                setOutput("");
                setRaw("");
              }}
              disabled={!output}
              className="rounded-full px-3 py-2.5 text-sm text-muted hover:text-foreground disabled:opacity-40"
            >
              Svuota
            </button>
            <label className="ml-auto flex items-center gap-2 text-sm text-muted">
              Lingua
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value)}
                className="rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-foreground"
              >
                {LANGS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="mt-4 text-xs leading-5 text-muted">
            Puoi dettare la punteggiatura: &laquo;virgola&raquo;, &laquo;punto&raquo;, &laquo;punto interrogativo&raquo;, &laquo;a capo&raquo;. Nel browser il
            riconoscimento vocale è quello di Chrome, Edge o Safari, che può elaborare l&apos;audio sui server del produttore del browser. Vocabolario
            e cronologia restano solo su questo dispositivo.
          </p>
        </section>

        <aside className="space-y-8 lg:border-l lg:border-border lg:pl-8">
          <section aria-labelledby="vf-vocab">
            <h2 id="vf-vocab" className="text-sm font-semibold">
              Il tuo vocabolario
            </h2>
            <p className="mt-1 text-xs leading-5 text-muted">Nomi e termini che il riconoscimento sbaglia: li correggo ogni volta.</p>
            <form onSubmit={addWord} className="mt-3 flex items-center gap-1.5">
              <input
                value={newFrom}
                onChange={(e) => setNewFrom(e.target.value)}
                placeholder="Sento"
                aria-label="Parola come viene riconosciuta"
                className="w-0 flex-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              />
              <input
                value={newTo}
                onChange={(e) => setNewTo(e.target.value)}
                placeholder="Scrivo"
                aria-label="Parola corretta"
                className="w-0 flex-1 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-sm"
              />
              <button type="submit" aria-label="Aggiungi al vocabolario" className="rounded-lg border border-border p-2 hover:bg-surface2">
                <Plus className="h-4 w-4" aria-hidden />
              </button>
            </form>
            {vocab.length ? (
              <ul className="mt-3 space-y-1">
                {vocab.map((v) => (
                  <li key={v.from} className="group flex items-center gap-2 rounded-lg px-2 py-1 text-sm hover:bg-surface2">
                    <span className="truncate text-muted">{v.from}</span>
                    <span aria-hidden className="text-dim">
                      →
                    </span>
                    <span className="truncate font-medium">{v.to}</span>
                    <button
                      type="button"
                      onClick={() => setVocab((all) => all.filter((x) => x.from !== v.from))}
                      aria-label={`Rimuovi ${v.from}`}
                      className="ml-auto rounded p-1 text-muted hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section aria-labelledby="vf-history">
            <div className="flex items-center justify-between">
              <h2 id="vf-history" className="text-sm font-semibold">
                Cronologia
              </h2>
              {history.length ? (
                <button
                  type="button"
                  onClick={() => setHistory([])}
                  className="inline-flex items-center gap-1 text-xs text-muted hover:text-foreground"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  Cancella
                </button>
              ) : null}
            </div>
            {history.length ? (
              <ul className="mt-3 space-y-1">
                {history.map((h) => (
                  <li key={h.at}>
                    <button
                      type="button"
                      onClick={() => {
                        setRaw(h.raw);
                        setOutput(h.text);
                        setMode(h.mode);
                      }}
                      className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-surface2"
                    >
                      <span className="line-clamp-2 text-sm">{h.text}</span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {MODES.find((m) => m.id === h.mode)?.label} ·{" "}
                        {new Date(h.at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-xs leading-5 text-muted">Le tue dettature compaiono qui. Toccane una per riaprirla.</p>
            )}
          </section>
        </aside>
      </main>
    </div>
  );
}
