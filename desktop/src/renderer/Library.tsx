import { useState } from "react";
import type { AppSettings } from "../services/storage/settings";

const card = "mt-6 space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5";
const title = "text-sm font-semibold uppercase tracking-widest text-zinc-400";
const input = "min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-100";
const smallBtn = "rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-200 hover:bg-zinc-800";

export function VocabularySection({
  entries,
  onChange,
}: {
  entries: AppSettings["vocabulary"];
  onChange: (next: AppSettings["vocabulary"]) => void;
}) {
  const [term, setTerm] = useState("");
  const [replace, setReplace] = useState("");

  const add = () => {
    const t = term.trim();
    if (!t || entries.some((e) => e.term.toLowerCase() === t.toLowerCase())) return;
    onChange([...entries, replace.trim() ? { term: t, replace: replace.trim() } : { term: t }]);
    setTerm("");
    setReplace("");
  };

  return (
    <section className={card}>
      <h2 className={title}>Vocabolario</h2>
      <p className="text-xs leading-5 text-zinc-500">
        Nomi e termini da riconoscere meglio. Se scrivi anche &laquo;sostituisci con&raquo;, la parola dettata viene cambiata (es. vf → VoiceFlow).
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input aria-label="Parola" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Parola" className={input} />
        <input aria-label="Sostituisci con" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Sostituisci con (facoltativo)" className={input} />
        <button type="submit" className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-zinc-100">
          Aggiungi
        </button>
      </form>
      {entries.length ? (
        <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-950">
          {entries.map((e) => (
            <li key={e.term} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="text-zinc-100">{e.term}</span>
              {e.replace ? <span className="text-zinc-500">→ {e.replace}</span> : null}
              <button type="button" onClick={() => onChange(entries.filter((x) => x.term !== e.term))} className={`ml-auto ${smallBtn}`}>
                Rimuovi
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export function HistorySection({
  entries,
  enabled,
  onClear,
  onToggle,
}: {
  entries: AppSettings["history"];
  enabled: boolean;
  onClear: () => void;
  onToggle: (on: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const shown = entries.filter((e) => e.text.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section className={card}>
      <div className="flex items-center justify-between gap-3">
        <h2 className={title}>Storico</h2>
        {entries.length ? (
          <button type="button" onClick={onClear} className={smallBtn}>
            Svuota
          </button>
        ) : null}
      </div>
      <label className="flex items-center justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3">
        <span className="text-sm text-zinc-200">
          Salva le dettature
          <span className="block text-xs text-zinc-500">Le ultime 100, solo su questo PC. Spento: non viene salvato più nulla.</span>
        </span>
        <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} className="h-4 w-4 accent-white" />
      </label>
      {entries.length ? (
        <>
          <input aria-label="Cerca nello storico" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cerca…" className={`w-full ${input}`} />
          <ul className="max-h-72 divide-y divide-zinc-800 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950">
            {shown.map((e) => (
              <li key={e.at} className="flex items-start gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-6 text-zinc-200">{e.text}</p>
                  <p className="text-xs text-zinc-500">{new Date(e.at).toLocaleString("it-IT")}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(e.text).then(() => setCopied(e.at));
                  }}
                  className={`shrink-0 ${smallBtn}`}
                >
                  {copied === e.at ? "Copiato" : "Copia"}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm text-zinc-500">Nessuna dettatura ancora.</p>
      )}
    </section>
  );
}
