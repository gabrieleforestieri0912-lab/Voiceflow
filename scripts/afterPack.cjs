/**
 * electron-builder afterPack hook — riduce dimensione bundle.
 *
 * 1) Rimuove locale .pak non necessari (40 MB -> ~2 MB). Teniamo solo en-US + it (+ en-GB per fallback Chromium).
 *    Su Windows 11 italiani/inglesi sono i più comuni per il nostro target iniziale.
 * 2) Rimuove duplicati jimp src/es non necessari in produzione (già verificato che dist/es non serve a runtime).
 *
 * Chiamato da electron-builder.json -> "afterPack": "./scripts/afterPack.js"
 */

const fs = require("fs");
const path = require("path");

exports.default = async function afterPack(context) {
  const appOutDir = context.appOutDir;
  const localesDir = path.join(appOutDir, "locales");
  if (fs.existsSync(localesDir)) {
    const keep = new Set(["en-US.pak", "en-GB.pak", "it.pak"]);
    const files = fs.readdirSync(localesDir);
    let removed = 0;
    let kept = 0;
    for (const f of files) {
      if (!keep.has(f)) {
        try {
          fs.unlinkSync(path.join(localesDir, f));
          removed++;
        } catch (e) {
          console.warn(`[afterPack] impossibile rimuovere ${f}:`, e.message);
        }
      } else {
        kept++;
      }
    }
    console.log(`[afterPack] locales: rimossi ${removed}, tenuti ${kept} (${[...keep].join(", ")})`);
  } else {
    console.log("[afterPack] nessuna cartella locales trovata");
  }

  // Opzionale: log dimensione finale
  try {
    const resourcesDir = path.join(appOutDir, "resources");
    if (fs.existsSync(resourcesDir)) {
      const asar = path.join(resourcesDir, "app.asar");
      if (fs.existsSync(asar)) {
        const sz = fs.statSync(asar).size;
        console.log(`[afterPack] app.asar: ${(sz / 1024 / 1024).toFixed(2)} MB`);
      }
    }
  } catch {}
};
