import { useCallback, useEffect, useState } from "react";
import type { UpdateStatus } from "../main/updater.js";
import { Toggle, buttonCls } from "./ui";

type UpdateInfo = { currentVersion: string; releaseUrl: string; packaged: boolean };

const IDLE: UpdateStatus = { state: "idle", currentVersion: "0.0.0", autoCheck: true };

/**
 * Aggiornamenti — Giorno 6, Fase 3.
 * Superficie discreta: niente popup, solo lo stato + due azioni ("Riavvia e aggiorna" /
 * "Più tardi"). Il riavvio viene rifiutato dal main se l'utente sta dettando.
 */
export function UpdateSection() {
  const [status, setStatus] = useState<UpdateStatus>(IDLE);
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const [s, i] = (await Promise.all([
          window.voiceflow.invoke("update:getStatus"),
          window.voiceflow.invoke("update:info"),
        ])) as [UpdateStatus, UpdateInfo];
        setStatus(s ?? IDLE);
        setInfo(i);
      } catch {
        // updater non disponibile: la sezione resta in stato idle
      }
    })();
    const off = window.voiceflow.on("update:status", (s) => setStatus(s as UpdateStatus));
    return () => off();
  }, []);

  const checkNow = useCallback(async () => {
    setBusy(true);
    setNotice("");
    try {
      const s = (await window.voiceflow.invoke("update:check")) as UpdateStatus;
      setStatus(s);
      if (s.state === "up-to-date") setNotice("Sei già all'ultima versione.");
      if (s.state === "error") setNotice(s.message ?? "Controllo non riuscito.");
    } finally {
      setBusy(false);
    }
  }, []);

  const restartNow = useCallback(async () => {
    setBusy(true);
    try {
      const res = (await window.voiceflow.invoke("update:restartNow")) as {
        ok: boolean;
        deferred: boolean;
        reason?: string;
        status: UpdateStatus;
      };
      if (res.status) setStatus(res.status);
      if (res.deferred) setNotice(res.reason ?? "Aggiornamento rimandato al prossimo avvio.");
      else if (!res.ok) setNotice(res.reason ?? "Impossibile riavviare ora.");
    } finally {
      setBusy(false);
    }
  }, []);

  const snooze = useCallback(async () => {
    const s = (await window.voiceflow.invoke("update:snooze")) as UpdateStatus;
    setStatus(s);
    setNotice("Ok — si applica al prossimo riavvio.");
  }, []);

  const toggleAuto = useCallback(
    async (enabled: boolean) => {
      const settings = (await window.voiceflow.invoke("settings:set", "autoUpdate", enabled)) as { autoUpdate: boolean };
      setStatus((prev) => ({ ...prev, autoCheck: settings.autoUpdate, state: enabled ? "idle" : "disabled" }));
      setNotice(enabled ? "Controllo automatico attivo." : "Controllo automatico disattivato: potrai sempre controllare a mano.");
    },
    [],
  );

  const current = info?.currentVersion ?? status.currentVersion;
  const autoCheck = status.autoCheck !== false;

  const headline =
    status.state === "checking"
      ? "Controllo in corso…"
      : status.state === "available"
        ? `v${status.pendingVersion ?? "?"} disponibile — download in background`
        : status.state === "downloading"
          ? `Download aggiornamento… ${status.percent ?? 0}%`
          : status.state === "ready"
            ? `v${status.pendingVersion ?? "?"} pronta da installare`
            : status.state === "up-to-date"
              ? "Sei all'ultima versione"
              : status.state === "disabled"
                ? "Aggiornamenti automatici disattivati"
                : status.state === "error"
                  ? "Controllo aggiornamenti non riuscito"
                  : "Nessun aggiornamento in attesa";

  const tone =
    status.state === "ready"
      ? "border-emerald-500/30 bg-emerald-500/10"
      : status.state === "error"
        ? "border-amber-500/30 bg-amber-500/10"
        : "border-transparent bg-zinc-800/70";

  return (
    <section className="space-y-4">
      <p className="text-[14px] text-zinc-400">
        VoiceFlow controlla da sola all&apos;avvio e ogni 6 ore. Scarica in background e installa al riavvio, mai mentre stai dettando.
        Versione installata: {current}.
      </p>

      <div className={`rounded-xl border p-4 ${tone}`}>
        <div className="flex items-center gap-3">
          <span
            className={[
              "h-2.5 w-2.5 rounded-full",
              status.state === "ready"
                ? "bg-emerald-400"
                : status.state === "downloading" || status.state === "checking"
                  ? "animate-pulse bg-amber-400"
                  : status.state === "error"
                    ? "bg-amber-400"
                    : "bg-zinc-600",
            ].join(" ")}
          />
          <span className="text-sm font-medium text-zinc-100">{headline}</span>
        </div>

        {status.state === "downloading" ? (
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-emerald-400 transition-[width] duration-300"
              style={{ width: `${Math.min(100, Math.max(0, status.percent ?? 0))}%` }}
            />
          </div>
        ) : null}

        {status.message ? <p className="mt-2 text-xs leading-5 text-zinc-400">{status.message}</p> : null}
        {notice ? <p className="mt-2 text-xs leading-5 text-emerald-300/90">{notice}</p> : null}
        {status.lastCheckedAt ? (
          <p className="mt-1 text-xs text-zinc-500">
            Ultimo controllo: {new Date(status.lastCheckedAt).toLocaleString("it-IT")}
          </p>
        ) : null}

        <div className="mt-3 flex flex-wrap gap-2">
          {status.state === "ready" ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={restartNow}
                className="rounded-lg bg-zinc-100 px-3 py-1.5 text-[13px] font-semibold text-zinc-900 hover:bg-white disabled:opacity-50"
              >
                Riavvia e aggiorna
              </button>
              <button
                type="button"
                onClick={snooze}
                className={buttonCls}
              >
                Più tardi
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy || status.state === "checking"}
              onClick={checkNow}
              className={buttonCls}
            >
              {busy || status.state === "checking" ? "Controllo…" : "Controlla ora"}
            </button>
          )}
          {info?.releaseUrl ? (
            <a
              href={info.releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full px-3 py-1.5 text-xs text-zinc-400 underline decoration-zinc-700 underline-offset-4 hover:text-zinc-200"
            >
              Release notes
            </a>
          ) : null}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-xl bg-zinc-800/70 px-4 py-3.5">
        <span className="text-[14px] text-zinc-100">Aggiorna automaticamente</span>
        <Toggle label="Aggiorna automaticamente" checked={autoCheck} onChange={(v) => void toggleAuto(v)} />
      </div>

      {!info?.packaged ? (
        <p className="text-xs leading-5 text-zinc-500">
          In sviluppo il controllo reale è attivo solo nella build installata, oppure puntando <code className="rounded bg-zinc-900 px-1 py-0.5">VOICEFLOW_UPDATE_URL</code> a un feed <code className="rounded bg-zinc-900 px-1 py-0.5">generic</code> (usato dall&apos;harness di QA).
        </p>
      ) : null}
    </section>
  );
}
