/**
 * Storico trascrizioni — solo locale (Giorno 3 Fase 3 — rimandato)
 *
 * Scope MVP §3.2: "Meeting assistant, trascrizione file, cronologia ricercabile"
 * è esplicitamente FUORI scope MVP. Questo file è uno stub predisposto per Fase 2:
 * - Tabella SQLite locale `transcription_history` (solo locale, mai cloud)
 * - Retention configurabile default 30 giorni, pulizia automatica
 *
 * Oggi: better-sqlite3 non è usabile (fa abortire Electron, vedi README e scope §4.6),
 * quindi lo storico NON viene persistito. Quando SQLite sarà reintrodotto con rebuild
 * sicuro, questa interfaccia verrà implementata con better-sqlite3 o sql.js.
 *
 * Privacy: nessun contenuto trascrizione salvato lato cloud per default (vincolo Giorno 3).
 */

export type HistoryEntry = {
  id: string;
  text: string;
  createdAt: string; // ISO
  durationMs?: number;
  language?: string;
};

// Stub in-memory (non persistito tra riavvii — voluto per MVP fuori scope)
const mem: HistoryEntry[] = [];
const RETENTION_DAYS = 30;

export function addHistoryEntry(entry: Omit<HistoryEntry, "id" | "createdAt"> & { text: string }): HistoryEntry {
  const e: HistoryEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    ...entry,
  };
  mem.unshift(e);
  // Retention: tieni solo ultimi 100 in memoria stub
  if (mem.length > 100) mem.splice(100);
  return e;
}

export function getHistory(limit = 50): HistoryEntry[] {
  return mem.slice(0, limit);
}

export function clearHistory(): void {
  mem.length = 0;
}

export function purgeExpired(): number {
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const before = mem.length;
  for (let i = mem.length - 1; i >= 0; i--) {
    if (new Date(mem[i].createdAt).getTime() < cutoff) mem.splice(i, 1);
  }
  return before - mem.length;
}

// Schema SQLite futuro (quando better-sqlite3 sarà reintrodotto):
// CREATE TABLE transcription_history (
//   id TEXT PRIMARY KEY,
//   text TEXT NOT NULL,
//   created_at TEXT NOT NULL,
//   duration_ms INTEGER,
//   language TEXT
// );
// CREATE INDEX idx_history_created ON transcription_history(created_at);
// -- Cleanup: DELETE FROM transcription_history WHERE created_at < datetime('now', '-30 days');
