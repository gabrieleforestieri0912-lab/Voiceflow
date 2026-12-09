import { useState } from "react";
import type { AppSettings } from "../services/storage/settings";
import { Panel, Row, Toggle, buttonCls } from "./ui";

const input =
  "min-w-0 flex-1 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus-visible:border-zinc-400 focus-visible:outline-none";
const list = "divide-y divide-white/[0.06] overflow-hidden rounded-xl bg-zinc-800/70";
const smallBtn = "rounded-lg px-2.5 py-1 text-[12px] text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100";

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
    <div className="space-y-4">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input aria-label="Parola" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Parola, es. vf" className={input} />
        <input aria-label="Sostituisci con" value={replace} onChange={(e) => setReplace(e.target.value)} placeholder="Sostituisci con (facoltativo)" className={input} />
        <button type="submit" className="shrink-0 rounded-lg bg-zinc-100 px-3.5 py-2 text-[13px] font-semibold text-zinc-900 hover:bg-white">
          Aggiungi
        </button>
      </form>
      {entries.length ? (
        <ul className={list}>
          {entries.map((e) => (
            <li key={e.term} className="flex items-center gap-3 px-4 py-2.5 text-[14px]">
              <span className="text-zinc-100">{e.term}</span>
              {e.replace ? <span className="text-zinc-400">diventa {e.replace}</span> : null}
              <button type="button" onClick={() => onChange(entries.filter((x) => x.term !== e.term))} className={`ml-auto ${smallBtn}`}>
                Rimuovi
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[14px] text-zinc-400">Nessuna parola ancora. Aggiungi nomi propri, sigle o termini tecnici che usi spesso.</p>
      )}
    </div>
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
    <div className="space-y-4">
      <Panel>
        <Row label="Salva le dettature" hint="Le ultime 100, solo su questo PC. Spento, non viene salvato più nulla.">
          <Toggle label="Salva le dettature" checked={enabled} onChange={onToggle} />
        </Row>
      </Panel>
      {entries.length ? (
        <>
          <div className="flex gap-2">
            <input aria-label="Cerca nello storico" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cerca nelle dettature" className={input} />
            <button type="button" onClick={onClear} className={buttonCls}>
              Svuota
            </button>
          </div>
          <ul className={list}>
            {shown.map((e) => (
              <li key={e.at} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] leading-6 text-zinc-100">{e.text}</p>
                  <p className="mt-0.5 text-[12px] text-zinc-400">{new Date(e.at).toLocaleString("it-IT", { dateStyle: "medium", timeStyle: "short" })}</p>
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
          {query && !shown.length ? <p className="text-[14px] text-zinc-400">Nessuna dettatura contiene &laquo;{query}&raquo;.</p> : null}
        </>
      ) : (
        <p className="text-[14px] text-zinc-400">Nessuna dettatura ancora.</p>
      )}
    </div>
  );
}
