import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMode, applyVocabulary } from "./modes.ts";

const said = "ehm ciao marco virgola domani alle dieci facciamo la call punto poi ti mando il recap punto interrogativo";

test("pulito: punteggiatura vocale, intercalari, maiuscole", () => {
  assert.equal(applyMode(said, "pulito"), "Ciao marco, domani alle dieci facciamo la call. Poi ti mando il recap?");
});

test("messaggio: niente punto finale", () => {
  assert.equal(applyMode("ok arrivo tra cinque minuti", "messaggio"), "Ok arrivo tra cinque minuti");
});

test("email: saluto, corpo, chiusura", () => {
  assert.equal(
    applyMode("ciao luca punto ti mando il preventivo punto fammi sapere entro venerdì", "email"),
    "Ciao luca,\n\nTi mando il preventivo. Fammi sapere entro venerdì.\n\nUn saluto,",
  );
});

test("email: saluto seguito da virgola nella stessa frase", () => {
  assert.equal(
    applyMode("ciao giulia virgola ho visto il preventivo punto a presto", "email"),
    "Ciao giulia,\n\nHo visto il preventivo. A presto.\n\nUn saluto,",
  );
});

test("elenco: frasi e 'poi' diventano punti", () => {
  assert.equal(applyMode("comprare il latte poi chiamare il dentista punto pagare la bolletta", "elenco"),
    "- Comprare il latte\n- Chiamare il dentista\n- Pagare la bolletta");
});

test("verbatim: non tocca le parole", () => {
  assert.equal(applyMode("  ehm  ciao virgola tutto ok ", "verbatim"), "ehm ciao virgola tutto ok");
});

test("'punto' come nome non diventa punteggiatura", () => {
  assert.equal(applyMode("a che punto siamo col progetto", "pulito"), "A che punto siamo col progetto.");
});

test("vocabolario: sostituisce parole intere, ignora maiuscole", () => {
  assert.equal(applyVocabulary("apri voice flow e poi superbase", [
    { from: "voice flow", to: "VoiceFlow" },
    { from: "superbase", to: "Supabase" },
  ]), "apri VoiceFlow e poi Supabase");
  assert.equal(applyVocabulary("superbasement", [{ from: "superbase", to: "Supabase" }]), "superbasement");
});

test("a capo detto a voce", () => {
  assert.equal(applyMode("prima riga a capo seconda riga", "pulito"), "Prima riga\nSeconda riga.");
});
