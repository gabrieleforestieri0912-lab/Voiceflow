import type { Metadata, Viewport } from "next";
import { Dictation } from "@/components/app/Dictation";

export const metadata: Metadata = {
  title: "VoiceFlow — detta nel browser",
  description: "Tieni premuto, parla, rilascia. Scegli il tono e copia il testo dove ti serve. Installabile su telefono e computer.",
  appleWebApp: { capable: true, title: "VoiceFlow", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#0B0D10" };

export default function AppPage() {
  return <Dictation />;
}
