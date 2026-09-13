/**
 * Client trascrizione lato main — Giorno 3 Fase 2
 *
 * Esegue la chiamata di rete verso Supabase Edge Function `transcribe-audio`
 * dal processo main (non renderer) per superficie di attacco minima.
 * Il renderer invia blob via IPC (base64) e il main fa fetch.
 *
 * Retry: max 2 tentativi totali (1 retry) su errori rete/5xx.
 * Timeout: 30s per tentativo.
 * Errori sempre strutturati { error, code? }, mai crash.
 */

export type TranscribeResult = { text: string } | { error: string; code?: string };

function getEnv(name: string): string | undefined {
  // In Electron main, Vite espone VITE_* via process.env e import.meta.env
  const metaEnv = (globalThis as unknown as { __vite_env__?: Record<string, string> }).__vite_env__;
  if (metaEnv?.[name]) return metaEnv[name];
  // @ts-ignore
  const viteEnv = (typeof import.meta !== "undefined" ? (import.meta as unknown as { env?: Record<string, string> }).env : undefined);
  if (viteEnv?.[name]) return viteEnv[name];
  return process.env[name];
}

function mimeToExt(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}

export async function transcribeInMain(opts: {
  audioBase64: string;
  mimeType: string;
  language?: string;
  vocabulary?: string[];
}): Promise<TranscribeResult> {
  const fnUrl =
    getEnv("VITE_TRANSCRIBE_FUNCTION_URL") ||
    (getEnv("VITE_SUPABASE_URL") ? `${getEnv("VITE_SUPABASE_URL")}/functions/v1/transcribe-audio` : undefined);
  // Fallback legacy endpoint
  const legacyUrl = getEnv("VITE_SUPABASE_URL") ? `${getEnv("VITE_SUPABASE_URL")}/functions/v1/transcribe` : undefined;
  const anonKey = getEnv("VITE_SUPABASE_ANON_KEY");
  const licenseKey = getEnv("VITE_LICENSE_KEY");

  const targetUrl = fnUrl || legacyUrl;
  if (!targetUrl) {
    return {
      error:
        "Trascrizione non configurata: manca VITE_TRANSCRIBE_FUNCTION_URL (o VITE_SUPABASE_URL) in .env. Vedi .env.example e docs/scope.md §5.",
      code: "NOT_CONFIGURED",
    };
  }

  let buffer: Buffer;
  try {
    buffer = Buffer.from(opts.audioBase64, "base64");
  } catch {
    return { error: "Audio non valido (base64).", code: "INVALID_AUDIO" };
  }

  if (buffer.length > 10 * 1024 * 1024) {
    return { error: "Audio troppo lungo/grande (max ~60s / 10 MB). Prova con una dettatura più breve.", code: "AUDIO_TOO_LARGE" };
  }
  if (buffer.length < 1000) {
    return { error: "Audio troppo breve — tieni premuto Ctrl+Spazio mentre parli.", code: "AUDIO_TOO_SHORT" };
  }

  const ext = mimeToExt(opts.mimeType || "audio/webm");
  // Node fetch FormData con Blob
  const blob = new Blob([buffer], { type: opts.mimeType || "audio/webm" });

  const makeForm = () => {
    const form = new FormData();
    form.append("audio", blob, `voiceflow-${Date.now()}.${ext}`);
    if (opts.language && opts.language !== "auto") form.append("language", opts.language);
    if (opts.vocabulary && opts.vocabulary.length > 0) {
      form.append("vocabulary", JSON.stringify(opts.vocabulary.slice(0, 50)));
    }
    return form;
  };

  const headers: Record<string, string> = {};
  if (anonKey) headers["apikey"] = anonKey;
  if (anonKey) headers["Authorization"] = `Bearer ${anonKey}`;
  if (licenseKey) headers["x-license-key"] = licenseKey;

  // Retry max 2 tentativi (1 retry) su rete/5xx/timeout
  let lastError: TranscribeResult = { error: "Errore sconosciuto.", code: "UNKNOWN" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(targetUrl, {
        method: "POST",
        headers,
        body: makeForm(),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.ok) {
        const json = (await res.json().catch(() => null)) as { text?: string; error?: string; code?: string } | null;
        if (!json) return { error: "Risposta trascrizione non valida (JSON atteso).", code: "MALFORMED_RESPONSE" };
        if (json.error) return { error: json.error, code: json.code };
        if (typeof json.text === "string" && json.text.trim()) return { text: json.text.trim() };
        return { error: "Risposta trascrizione senza campo text.", code: "MISSING_TEXT" };
      }

      // Non-ok: leggi body
      const body = await res.text().catch(() => "");
      let parsed: { error?: string; code?: string } | null = null;
      try {
        parsed = JSON.parse(body);
      } catch {}
      const msg = parsed?.error || body || res.statusText;
      const code = parsed?.code;

      // Errori non ritentabili: 4xx (tranne 429 che può essere quota)
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        return { error: `Trascrizione fallita: ${msg}`, code: code || `HTTP_${res.status}` };
      }
      // 429 quota / rate limit → non ritentare se quota superata
      if (res.status === 429) {
        return { error: msg || "Limite raggiunto, riprova più tardi.", code: code || "RATE_LIMITED" };
      }
      // 5xx → ritenta una volta, altrimenti errore
      lastError = { error: `Trascrizione fallita (HTTP ${res.status}): ${msg}`, code: code || `HTTP_${res.status}` };
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
        continue;
      }
      return lastError;
    } catch (err) {
      clearTimeout(timeout);
      const e = err as Error;
      if (e.name === "AbortError") {
        lastError = { error: "Timeout trascrizione (30s). Controlla la connessione e riprova.", code: "TIMEOUT" };
      } else {
        lastError = { error: `Errore rete trascrizione: ${e.message}`, code: "NETWORK_ERROR" };
      }
      // Rete assente → ritenta una volta se non è l'ultimo tentativo
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
        continue;
      }
      return lastError;
    } finally {
      clearTimeout(timeout);
    }
  }
  return lastError;
}
