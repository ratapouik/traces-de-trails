import test from "node:test";
import assert from "node:assert/strict";
import { filtrer } from "../site/js/filtres.js";

const t = (nom, distance, dplus, creeLe, lieu = "") => ({ nom, distance, dplus, creeLe, lieu, auteur: "Léa", commentaire: "" });
const traces = [t("Crêtes", 20000, 900, 1, "Chartreuse"), t("Lac", 8000, null, 3), t("Alpages", 35000, 50, 2, "Belledonne")];
const noms = (f) => filtrer(traces, f).map((x) => x.nom);

test("recherche sans accents ni majuscules, sur tous les mots", () => {
  assert.deepEqual(noms({ texte: "CRETES char" }), ["Crêtes"]);
  assert.deepEqual(noms({ texte: "lea lac" }), ["Lac"]);
  assert.deepEqual(noms({ texte: "crêtes belledonne" }), []);
});
test("tranche de distance : la borne haute est exclue", () => {
  assert.deepEqual(noms({ tranche: "10-20" }), []);
  assert.deepEqual(noms({ tranche: "20-30" }), ["Crêtes"]);
});
test("tris ; sans altitude, une trace passe en dernier", () => {
  assert.deepEqual(noms({}), ["Lac", "Alpages", "Crêtes"]);
  assert.deepEqual(noms({ tri: "plat" }), ["Alpages", "Crêtes", "Lac"]);
  assert.deepEqual(noms({ tri: "nom" }), ["Alpages", "Crêtes", "Lac"]);
});
