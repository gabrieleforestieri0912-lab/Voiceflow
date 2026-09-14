import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import Overlay from "./Overlay";
import Onboarding from "./Onboarding";
import "./index.css";

// Giorno 5 — crash reporting renderer: inoltra errori non catturati al main (file log locale).
// Non invia conteúdo dettato, solo message/stack.
window.addEventListener("error", (e) => {
  try {
    window.voiceflow.invoke("crash:reportRenderer", {
      message: e.message || String(e.error ?? "window.onerror"),
      stack: (e.error as Error)?.stack,
      type: "rendererError",
    });
  } catch {
    // ignore — non rompere l'app se IPC non pronto
  }
});
window.addEventListener("unhandledrejection", (e) => {
  try {
    const reason = e.reason as Error;
    window.voiceflow.invoke("crash:reportRenderer", {
      message: reason?.message ?? String(e.reason),
      stack: reason?.stack,
      type: "unhandledRejection",
    });
  } catch {
    // ignore
  }
});

const hash = window.location.hash.replace(/^#/, "");
const isOverlay = hash === "overlay";
const isOnboarding = hash === "onboarding";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");

let view: React.ReactNode;
if (isOverlay) view = <Overlay />;
else if (isOnboarding) view = <Onboarding />;
else view = <App />;

createRoot(root).render(<React.StrictMode>{view}</React.StrictMode>);
