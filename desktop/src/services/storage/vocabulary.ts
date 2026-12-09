/**
 * Vocabolario custom — Giorno 3 Fase 3 (rimandato per scope MVP §3.2)
 *
 * Fuori scope MVP: "Vocabolario custom / parole personalizzate / sostituzioni" è
 * esplicitamente FUORI. Questo stub predispone l'interfaccia e il flusso Fase 2:
 * - Tabella SQLite locale `custom_vocabulary` (termini/abbreviazioni)
 * - Inclusi come contesto nel prompt inviato a `transcribe-audio`/`apply-mode`
 * - UI minima nelle impostazioni per gestire il vocabolario
 *
 * Oggi: persistenza via electron-store (già disponibile), non SQLite.
 * Quando SQLite sarà reintrodotto, migrare su tabella dedicata.
 */

import { getSettings, setSetting } from "./settings.js";

export type VocabularyEntry = {
  term: string;
  expansion?: string; // es. abbreviazione → forma estesa
};

const STORE_KEY = "custom_vocabulary" as unknown as keyof import("./settings.js").AppSettings;

// Legge da electron-store se presente, altrimenti vuoto
function load(): VocabularyEntry[] {
  try {
    const s = getSettings() as unknown as Record<string, unknown>;
    const raw = s[STORE_KEY as string];
    if (Array.isArray(raw)) return raw as VocabularyEntry[];
  } catch {}
  return [];
}

function save(entries: VocabularyEntry[]): void {
  try {
    setSetting(STORE_KEY as never, entries as never);
  } catch {}
}

export function getVocabulary(): VocabularyEntry[] {
  return load();
}

export function addVocabularyTerm(term: string, expansion?: string): VocabularyEntry[] {
  const t = term.trim();
  if (!t) return load();
  const cur = load();
  if (cur.some((e) => e.term.toLowerCase() === t.toLowerCase())) return cur;
  const next = [...cur, { term: t, expansion: expansion?.trim() || undefined }];
  save(next);
  return next;
}

export function removeVocabularyTerm(term: string): VocabularyEntry[] {
  const cur = load();
  const next = cur.filter((e) => e.term.toLowerCase() !== term.trim().toLowerCase());
  save(next);
  return next;
}

export function getVocabularyTermsForPrompt(): string[] {
  return load()
    .map((e) => (e.expansion ? `${e.term} (${e.expansion})` : e.term))
    .slice(0, 50);
}

// Schema SQLite futuro:
// CREATE TABLE custom_vocabulary (
//   id TEXT PRIMARY KEY,
//   term TEXT NOT NULL UNIQUE,
//   expansion TEXT,
//   created_at TEXT NOT NULL
// );
// -- Inclusione prompt: Vocabulary: term1, term2 (expansion), ...
