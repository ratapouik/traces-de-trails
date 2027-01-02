import test from "node:test";
import assert from "node:assert/strict";
import { mesurerAltitudes, SansChemin, suivre } from "../site/js/aimant.js";

const config = { itineraire: "https://ign.test/i", altitudes: "https://ign.test/a" };
const a = { lat: 45.1, lon: 5.1 };
const b = { lat: 45.2, lon: 5.2 };
const repondre = (statut, corps) => {
  const vus = [];
  globalThis.fetch = async (url, o) => { vus.push({ url: new URL(url), corps: o.body }); return new Response(JSON.stringify(corps), { status: statut }); };
  return vus;
};

test("la réponse de l'IGN devient une suite de points", async () => {
  const vus = repondre(200, { geometry: { coordinates: [[5.1, 45.1], [5.2, 45.2]] } });
  assert.deepEqual(await suivre(a, b, config), [{ ...a, ele: null }, { ...b, ele: null }]);
  assert.equal(vus[0].url.searchParams.get("start"), "5.100000,45.100000");
});

test("sans chemin et panne sont distingués", async () => {
  repondre(404, {});
  await assert.rejects(suivre(a, b, config), SansChemin);
  repondre(500, {});
  await assert.rejects(suivre(a, b, config), (e) => !(e instanceof SansChemin));
});

test("une coupure passagère est reprise", async () => {
  let essais = 0;
  globalThis.fetch = async () => {
    if (++essais === 1) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ geometry: { coordinates: [[5.1, 45.1], [5.2, 45.2]] } }));
  };
  assert.equal((await suivre(a, b, config)).length, 2);
  assert.equal(essais, 2);
});

test("hors de France, l'altitude connue est gardée", async () => {
  repondre(200, { elevations: [-99999, 812.4] });
  const points = [{ ...a, ele: 300 }, { ...b, ele: null }];
  await mesurerAltitudes(points, config);
  assert.deepEqual(points.map((p) => p.ele), [300, 812.4]);
});
