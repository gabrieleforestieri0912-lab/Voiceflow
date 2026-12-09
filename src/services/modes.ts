// Motore delle modalità di scrittura — locale, deterministico, nessuna rete.
// Usato dalla web app (/app), dalla landing e (copia) dall'app desktop:
// Copia di lib/modes.ts del sito (shortcut: file duplicato; tenerli identici, test in lib/modes.test.ts).

export type ModeId = "pulito" | "messaggio" | "email" | "elenco" | "verbatim";

export type VocabEntry = { from: string; to: string };

export const MODES: { id: ModeId; label: string; desc: string }[] = [
  { id: "pulito", label: "Pulito", desc: "Toglie gli intercalari, sistema maiuscole e punteggiatura." },
  { id: "messaggio", label: "Messaggio", desc: "Breve e diretto, senza punto finale. Per Slack e WhatsApp." },
  { id: "email", label: "Email", desc: "Saluto, paragrafi e chiusura, pronto da inviare." },
  { id: "elenco", label: "Elenco", desc: "Ogni frase diventa un punto. Per note e liste di cose da fare." },
  { id: "verbatim", label: "Parola per parola", desc: "Esattamente come l'hai detto." },
];

// Comandi di punteggiatura detti a voce (i riconoscitori vocali spesso non punteggiano).
const SPOKEN: [RegExp, string][] = [
  [/\s*\b(a capo|nuova riga|new line)\b\s*/gi, "\n"],
  [/\s*\bpunto e virgola\b/gi, ";"],
  [/\s*\bpunto interrogativo\b/gi, "?"],
  [/\s*\bpunto esclamativo\b/gi, "!"],
  [/\s*\bdue punti\b/gi, ":"],
  [/\s*\bvirgola\b/gi, ","],
  [/\s*\b(question mark)\b/gi, "?"],
  [/\s*\b(comma)\b/gi, ","],
  // "punto" da solo è anche un nome ("a che punto siamo"): lo converto solo se non segue un articolo/preposizione.
  [/(?<!\b(?:il|un|al|del|nel|sul|dal|che|quel|questo|ogni|lo)\s*)\s*\bpunto\b/gi, "."],
];

const FILLERS = /(^|[\s,])(ehm+|uhm+|ehh+|mmm+|cioè|tipo|um+|uh+)(?=[\s,.!?]|$),?/gi;

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function applyVocabulary(text: string, vocab: VocabEntry[]): string {
  let out = text;
  for (const { from, to } of vocab) {
    const f = from.trim();
    if (!f || !to.trim()) continue;
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(f)}(?![\\p{L}\\p{N}])`, "giu"), to.trim());
  }
  return out;
}

function tidy(text: string): string {
  let out = text;
  for (const [re, rep] of SPOKEN) out = out.replace(re, rep);
  out = out.replace(FILLERS, "$1");
  return out
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/([,.;:!?])(?=[^\s\d,.;:!?])/g, "$1 ")
    .replace(/([.!?])[.,]+/g, "$1")
    .replace(/^[,;:\s]+/, "")
    .trim();
}

function capitalize(text: string): string {
  return text.replace(/(^|[.!?]\s+|\n)(\p{Ll})/gu, (_m, pre: string, ch: string) => pre + ch.toUpperCase());
}

function endWithPeriod(text: string): string {
  return /[.!?:;]$/.test(text) || !text ? text : `${text}.`;
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function applyMode(raw: string, mode: ModeId, vocab: VocabEntry[] = []): string {
  const text = applyVocabulary(raw, vocab);
  if (mode === "verbatim") return text.replace(/[ \t]+/g, " ").trim();

  const clean = capitalize(tidy(text));
  if (!clean) return "";

  switch (mode) {
    case "messaggio":
      return clean.replace(/\.$/, "");
    case "elenco":
      return sentences(clean)
        .flatMap((s) => s.split(/,?\s+\b(?:e poi|poi|dopo)\b\s+/i))
        .map((s) => s.replace(/[.;,]+$/, "").trim())
        .filter(Boolean)
        .map((s) => `- ${s.charAt(0).toUpperCase()}${s.slice(1)}`)
        .join("\n");
    case "email": {
      const parts = sentences(endWithPeriod(clean));
      const greets = /^(ciao|salve|buongiorno|buonasera|gentile|caro|cara|hi|hello|dear)\b/i;
      let greeting = "Ciao,";
      if (parts.length && greets.test(parts[0])) {
        // "Ciao Giulia, ho visto…" → saluto "Ciao Giulia," e il resto nel corpo.
        const [head, ...rest] = parts[0].split(/,\s*/);
        if (head.length < 40) {
          greeting = `${head.replace(/[.!]$/, "")},`;
          const tail = rest.join(", ");
          if (tail) parts[0] = `${tail.charAt(0).toUpperCase()}${tail.slice(1)}`;
          else parts.shift();
        }
      }
      const paragraphs: string[] = [];
      for (let i = 0; i < parts.length; i += 2) paragraphs.push(parts.slice(i, i + 2).join(" "));
      return [greeting, ...paragraphs, "Un saluto,"].join("\n\n");
    }
    default:
      return endWithPeriod(clean);
  }
}
