/**
 * Client trascrizione — cloud-only via Supabase Edge Function proxy.
 * Mai chiave OpenAI nel bundle Electron.
 *
 * Giorno 3: la chiamata di rete vive nel processo main (src/main/transcription.ts)
 * per superficie di attacco minima. Il renderer invia blob via IPC (base64).
 * Fallback: se window.voiceflow non è disponibile (test/smoke), usa fetch diretto
 * con stesso retry limitato (max 2 tentativi).
 */

export type TranscribeResult = { text: string } | { error: string; code?: string };

function getEnv(name: string): string | undefined {
  const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
  return env?.[name];
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  // btoa su chunk per evitare stack overflow su blob grandi
  let binary = "";
  const bytes = new Uint8Array(buf);
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function transcribeViaIpc(blob: Blob, language: string, vocabulary?: string[]): Promise<TranscribeResult | null> {
  const w = window as unknown as { voiceflow?: { invoke: (ch: string, payload: unknown) => Promise<unknown> } };
  if (!w.voiceflow) return null;
  try {
    const audioBase64 = await blobToBase64(blob);
    const res = (await w.voiceflow.invoke("transcription:transcribe", {
      audioBase64,
      mimeType: blob.type,
      language,
      vocabulary,
    })) as { ok: boolean; text?: string; error?: string; code?: string };
    if (res.ok && typeof res.text === "string") return { text: res.text };
    return { error: res.error || "Trascrizione fallita.", code: res.code };
  } catch (err) {
    return { error: `Errore IPC trascrizione: ${(err as Error).message}`, code: "IPC_ERROR" };
  }
}

export async function transcribeAudio(
  blob: Blob,
  language: string = "auto",
  vocabulary?: string[],
): Promise<TranscribeResult> {
  // Validazioni locali rapide (prima di IPC/rete)
  if (blob.size > 10 * 1024 * 1024) {
    return { error: "Audio troppo lungo/grande (max ~60s / 10 MB). Prova con una dettatura più breve.", code: "AUDIO_TOO_LARGE" };
  }
  if (blob.size < 1000) {
    return { error: "Audio troppo breve — tieni premuto Ctrl+Spazio mentre parli.", code: "AUDIO_TOO_SHORT" };
  }

  // Giorno 3: preferisci IPC verso main (rete dal main, non dal renderer)
  const ipcRes = await transcribeViaIpc(blob, language, vocabulary);
  if (ipcRes) return ipcRes;

  // Fallback diretto (test/smoke o se preload non disponibile) — già con retry max 2
  const fnUrl =
    getEnv("VITE_TRANSCRIBE_FUNCTION_URL") ||
    (getEnv("VITE_SUPABASE_URL") ? `${getEnv("VITE_SUPABASE_URL")}/functions/v1/transcribe-audio` : undefined) ||
    (getEnv("VITE_SUPABASE_URL") ? `${getEnv("VITE_SUPABASE_URL")}/functions/v1/transcribe` : undefined);
  const anonKey = getEnv("VITE_SUPABASE_ANON_KEY");

  if (!fnUrl) {
    return {
      error:
        "Trascrizione non configurata: manca VITE_TRANSCRIBE_FUNCTION_URL (o VITE_SUPABASE_URL) in .env. Vedi .env.example e docs/scope.md §5.",
      code: "NOT_CONFIGURED",
    };
  }

  const form = new FormData();
  const ext = mimeToExt(blob.type);
  form.append("audio", blob, `voiceflow-${Date.now()}.${ext}`);
  if (language && language !== "auto") form.append("language", language);
  if (vocabulary && vocabulary.length > 0) form.append("vocabulary", JSON.stringify(vocabulary.slice(0, 50)));

  const headers: Record<string, string> = {};
  if (anonKey) headers["apikey"] = anonKey;
  if (anonKey) headers["Authorization"] = `Bearer ${anonKey}`;

  // Retry max 2 tentativi su 5xx/rete/timeout
  let lastError: TranscribeResult = { error: "Errore sconosciuto.", code: "UNKNOWN" };
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    try {
      const res = await fetch(fnUrl, {
        method: "POST",
        headers,
        body: form,
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as { text?: string; error?: string; code?: string } | null;
        if (!json) return { error: "Risposta trascrizione non valida (JSON atteso).", code: "MALFORMED_RESPONSE" };
        if (json.error) return { error: json.error, code: json.code };
        if (typeof json.text === "string") return { text: json.text };
        return { error: "Risposta trascrizione senza campo text.", code: "MISSING_TEXT" };
      }
      const body = await res.text().catch(() => "");
      let parsed: { error?: string; code?: string } | null = null;
      try { parsed = JSON.parse(body); } catch {}
      const msg = parsed?.error || body || res.statusText;
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        return { error: `Trascrizione fallita: ${msg}`, code: parsed?.code || `HTTP_${res.status}` };
      }
      lastError = { error: `Trascrizione fallita (HTTP ${res.status}): ${msg}`, code: parsed?.code || `HTTP_${res.status}` };
      if (attempt === 0 && res.status >= 500) { await new Promise((r) => setTimeout(r, 800)); continue; }
      return lastError;
    } catch (err) {
      clearTimeout(timeout);
      const e = err as Error;
      if (e.name === "AbortError") lastError = { error: "Timeout trascrizione (30s). Controlla la connessione e riprova.", code: "TIMEOUT" };
      else lastError = { error: `Errore rete trascrizione: ${e.message}`, code: "NETWORK_ERROR" };
      if (attempt === 0) { await new Promise((r) => setTimeout(r, 600)); continue; }
      return lastError;
    } finally {
      clearTimeout(timeout);
    }
  }
  return lastError;
}

function mimeToExt(mime: string): string {
  if (mime.includes("webm")) return "webm";
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("m4a")) return "m4a";
  if (mime.includes("wav")) return "wav";
  if (mime.includes("mpeg") || mime.includes("mp3")) return "mp3";
  return "webm";
}
