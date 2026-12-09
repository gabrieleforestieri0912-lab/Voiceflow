import type { ReactNode } from "react";

export type Page = "home" | "dettatura" | "riunioni" | "modelli" | "suoni" | "vocabolario" | "storico" | "generali" | "scorciatoie" | "aggiornamenti";

// Icone a tratto 24×24 (currentColor), una per pagina.
const ICONS: Record<Page, string> = {
  home: "M4 10.5 12 4l8 6.5V20h-5v-5.5H9V20H4z",
  dettatura: "M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5",
  riunioni: "M4 6.5h16v13H4zM4 10.5h16M8.5 4v4M15.5 4v4",
  modelli: "M12 3.5 19.5 7.75v8.5L12 20.5l-7.5-4.25v-8.5zM4.5 7.75 12 12l7.5-4.25M12 12v8.5",
  suoni: "M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11",
  vocabolario: "M5 4.5h11.5a2 2 0 0 1 2 2v13H7a2 2 0 0 1-2-2zM5 17.5a2 2 0 0 1 2-2h11.5M9 8.5h6",
  storico: "M12 7.5V12l3 2M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0Z",
  generali: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
  scorciatoie: "M3.5 7h17v10h-17zM7 10.5h1M11.5 10.5h1M16 10.5h1M8 13.75h8",
  aggiornamenti: "M19.5 11A7.5 7.5 0 0 0 6 6.5L4.5 8M4.5 4v4h4M4.5 13A7.5 7.5 0 0 0 18 17.5l1.5-1.5M19.5 20v-4h-4",
};

export const NAV: { id: Page; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "dettatura", label: "Dettatura" },
  { id: "riunioni", label: "Riunioni" },
  { id: "modelli", label: "Modelli" },
  { id: "vocabolario", label: "Vocabolario" },
  { id: "storico", label: "Storico" },
  { id: "scorciatoie", label: "Scorciatoie" },
  { id: "suoni", label: "Suoni" },
  { id: "generali", label: "Generali" },
  { id: "aggiornamenti", label: "Aggiornamenti" },
];

export function Icon({ page, className = "h-[18px] w-[18px]" }: { page: Page; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d={ICONS[page]} />
    </svg>
  );
}

/** Gruppo di impostazioni: righe separate da linee sottili, come un pannello di sistema. */
export function Panel({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl bg-zinc-800/70">{children}</div>;
}

export function Row({ label, hint, children }: { label: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-6 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="text-[14px] text-zinc-100">{label}</p>
        {hint ? <p className="mt-0.5 text-[13px] leading-5 text-zinc-400">{hint}</p> : null}
      </div>
      {children ? <div className="shrink-0">{children}</div> : null}
    </div>
  );
}

/** Tasti della scorciatoia; `lit` li accende in giallo mentre la scorciatoia è premuta. */
export function Keycaps({ combo, lit = false, size = "sm" }: { combo: string; lit?: boolean; size?: "sm" | "lg" }) {
  const big = size === "lg";
  return (
    <span className="inline-flex items-center gap-1.5" aria-label={`Scorciatoia ${combo}`}>
      {combo.split("+").map((k) => (
        <kbd
          key={k}
          className={[
            "inline-flex items-center justify-center rounded-lg font-sans font-semibold transition-colors duration-100",
            big ? "h-12 min-w-12 px-4 text-[17px] shadow-[inset_0_-3px_0_rgba(0,0,0,0.35)]" : "h-6 min-w-6 px-2 text-[12px] shadow-[inset_0_-2px_0_rgba(0,0,0,0.3)]",
            lit ? "bg-[#ffd60a] text-black" : "bg-zinc-700 text-zinc-100",
          ].join(" ")}
        >
          {k === "Space" ? "Spazio" : k}
        </kbd>
      ))}
    </span>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={[
        "relative h-6 w-10 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-300",
        checked ? "bg-zinc-100" : "bg-zinc-700",
      ].join(" ")}
    >
      <span
        className={[
          "absolute top-0.5 h-5 w-5 rounded-full transition-[left] duration-150",
          checked ? "left-[18px] bg-zinc-900" : "left-0.5 bg-zinc-400",
        ].join(" ")}
      />
    </button>
  );
}

export const selectCls =
  "max-w-60 rounded-lg border border-white/[0.08] bg-zinc-950 px-3 py-1.5 text-[13px] text-zinc-100 focus-visible:outline-2 focus-visible:outline-zinc-300";
export const buttonCls =
  "rounded-lg border border-white/[0.08] bg-zinc-700/60 px-3 py-1.5 text-[13px] text-zinc-100 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-zinc-300 disabled:opacity-50";
