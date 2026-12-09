import type { MetadataRoute } from "next";

// Rende /app installabile come app su Android, iOS (Aggiungi a Home), Windows e macOS.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "VoiceFlow",
    short_name: "VoiceFlow",
    description: "Detta, scegli il tono, copia. Dettatura vocale con modalità e vocabolario personale.",
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#0B0D10",
    theme_color: "#0B0D10",
    lang: "it",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
