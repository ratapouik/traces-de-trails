import test from "node:test";
import assert from "node:assert/strict";
import { dureePause, interrogerOsm } from "../site/js/revetement.js";

const points = [{ lat: 45, lon: 5, ele: null, m: 0 }, { lat: 45.01, lon: 5, ele: null, m: 1112 }];
const memoire = new Map();
globalThis.localStorage = { getItem: (k) => memoire.get(k) ?? null, setItem: (k, v) => memoire.set(k, v) };
function service(...reponses) {
  let n = 0;
  globalThis.fetch = async () => { const r = reponses[Math.min(n++, reponses.length - 1)]; if (r instanceof Error) throw r; return new Response(r.corps ?? "", { status: r.statut, headers: r.entetes }); };
  return () => n;
}

test("durée du blocage : en-tête, texte, ou défaut", () => {
  assert.equal(dureePause("30", ""), 30);
  assert.equal(dureePause(null, "Your address is blocked for 6.9 hours because"), 6.9 * 3600);
  assert.equal(dureePause(null, "blocked for 5 minutes"), 300);
  assert.equal(dureePause(null, "autre"), 600);
});

test("panne passagère : nouvel essai, puis réussite", async () => {
  const appels = service({ statut: 504 }, { statut: 200, corps: '{"elements":[]}' });
  assert.deepEqual(await interrogerOsm(points, "https://o.test", [0, 0]), []);
  assert.equal(appels(), 2);
});

test("refus 429 : une seule demande, puis plus rien avant la fin du blocage", async (t) => {
  const appels = service({ statut: 429, corps: "blocked for 2 hours" });
  await assert.rejects(interrogerOsm(points, "https://o.test", [0, 0]));
  await assert.rejects(interrogerOsm(points, "https://o.test", [0, 0]), /en pause/);
  assert.equal(appels(), 1);
  assert.ok(Number(memoire.get("pause-overpass")) > Date.now() + 7e6);
  const vrai = Date.now;
  t.after(() => { Date.now = vrai; });
  Date.now = () => vrai() + 7.3e6;
  const ensuite = service({ statut: 200, corps: '{"elements":[]}' });
  assert.deepEqual(await interrogerOsm(points, "https://o.test"), []);
  assert.equal(ensuite(), 1);
});
