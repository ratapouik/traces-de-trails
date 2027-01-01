import test from "node:test";
import assert from "node:assert/strict";
import { classePente, pointA, sections } from "../site/js/pentes.js";
import { bilan, classer, classerIgn, coderTroncons, decoderTroncons, dominant, lireIgn, lireOsm, rattacher, requete } from "../site/js/revetement.js";

// Trace plein nord : 1 m de distance = 1/111195 degré.
const M = 1 / 111195;
const trace = (longueur, ele = () => 0, pas = 50) =>
  Array.from({ length: longueur / pas + 1 }, (_, i) => ({ lat: 45 + i * pas * M, lon: 5, ele: ele(i * pas), m: i * pas }));
const KX = M / Math.cos(Math.PI / 4);
const chemin = (id, tags, pts) => ({ id, tags, geometry: pts.map(([x, y]) => ({ lon: 5 + x * KX, lat: 45 + y * M })) });

test("sections : pente moyenne et reste rattaché", () => {
  const s = sections(trace(1200, (m) => Math.min(m, 500) * 0.1), 500);
  assert.deepEqual(s.map((x) => [x.debut, x.fin]), [[0, 500], [500, 1200]]);
  assert.ok(Math.abs(s[0].pente - 10) < 1e-9);
  assert.equal(s[1].pente, 0);
});

test("sections : une bosse garde sa montée et sa descente", () => {
  const [s] = sections(trace(1000, (m) => 100 - Math.abs(m - 500) / 5), 1000);
  assert.deepEqual([s.pente, s.plus, s.moins], [0, 100, 100]);
});

test("sections : bornes interpolées entre deux points éloignés", () => {
  const s = sections(trace(1000, (m) => m * 0.2, 1000), 200);
  assert.equal(s.length, 5);
  assert.ok(s.every((x) => Math.abs(x.pente - 20) < 1e-6));
  assert.equal(pointA(trace(1000, (m) => m, 1000), 250).ele, 250);
});

test("classes de pente", () => {
  assert.equal(classePente(0).nom, "Presque plat");
  assert.match(classePente(25).nom, /Montée de plus/);
  assert.match(classePente(-25).nom, /Descente de plus/);
});

test("revêtement : saisi, déduit, ou inconnu", () => {
  assert.deepEqual(classer({ highway: "path", surface: "rock" }), { type: "rocher", deduit: false });
  assert.deepEqual(classer({ highway: "track", surface: "concrete:lanes" }), { type: "dur", deduit: false });
  assert.deepEqual(classer({ highway: "track", tracktype: "grade3" }), { type: "gravier", deduit: true, observe: true });
  assert.deepEqual(classer({ highway: "residential" }), { type: "dur", deduit: true });
  assert.deepEqual(classer({ highway: "path" }), { type: "sentier", deduit: false });
  assert.deepEqual(classer({ highway: "track" }), { type: "chemin", deduit: false });
  assert.deepEqual(classerIgn("Route empierrée"), { type: "gravier", deduit: true });
  assert.deepEqual(classerIgn("Route à 1 chaussée"), { type: "dur", deduit: true });
  assert.deepEqual(classerIgn("Chemin"), { type: "chemin", deduit: false });
});

test("rattachement : suit le chemin parallèle, ignore la route croisée", () => {
  const t = rattacher(trace(2000), { osm: lireOsm([
    chemin(1, { highway: "path", surface: "ground" }, [[5, 0], [5, 1000]]),
    chemin(2, { highway: "secondary", surface: "asphalt" }, [[-300, 500], [300, 500]]),
    chemin(3, { highway: "track", tracktype: "grade2" }, [[-8, 1000], [-8, 1500]]),
  ]) });
  assert.deepEqual(t.map((x) => x.type), ["terre", "gravier", "absent"]);
  assert.ok(Math.abs(t[0].fin - 1000) <= 40 && Math.abs(t[1].fin - 1500) <= 40);
  const b = bilan(t);
  assert.ok(Math.abs(b.types.reduce((a, x) => a + x.part, 0) - 1) < 1e-9);
  assert.ok(Math.abs(b.deduit - 0.25) < 0.03);
  assert.equal(dominant(t, 900, 1500), "gravier");
});

test("rattachement : aucune donnée", () => {
  assert.deepEqual(rattacher(trace(500), {}), [{ debut: 0, fin: 500, type: "absent", deduit: false }]);
});

test("requête : bornée même pour une longue trace", () => {
  const longue = trace(100000).map((p, i) => ({ ...p, lon: 5 + Math.sin(i / 3) * 0.002 }));
  assert.ok(requete(longue).length < 9000);
});

test("tronçons enregistrés : aller-retour, et texte abîmé refusé", () => {
  const t = [{ debut: 0, fin: 500, type: "gravier", deduit: true }, { debut: 500, fin: 1200, type: "rocher", deduit: false }];
  assert.equal(coderTroncons(t), "g500e,r1200");
  assert.deepEqual(decoderTroncons("g500e,r1200", 1200), t);
  for (const x of ["", null, "z12", "g500,r200", "g500,"]) assert.equal(decoderTroncons(x, 1200), null);
});

test("combinaison : OSM exact, puis IGN, puis estimation OSM", () => {
  const ign = (id, nature, pts) => ({
    properties: { cleabs: id, nature },
    geometry: { type: "LineString", coordinates: chemin(0, {}, pts).geometry.map((p) => [p.lon, p.lat, 800]) },
  });
  const t = rattacher(trace(2500), {
    osm: lireOsm([
      chemin(1, { highway: "path", surface: "rock" }, [[0, 0], [0, 500]]),
      chemin(2, { highway: "residential" }, [[0, 500], [0, 1000]]),
      chemin(3, { highway: "track", tracktype: "grade5" }, [[0, 1500], [0, 2000]]),
      chemin(4, { highway: "track", tracktype: "grade5" }, [[0, 2000], [0, 2500]]),
    ]),
    ign: lireIgn([
      ign("a", "Chemin", [[2, 0], [2, 1000]]),
      ign("b", "Sentier", [[2, 1000], [2, 1500]]),
      ign("c", "Route à 1 chaussée", [[22, 2000], [22, 2500]]), // route voisine, pas celle de la trace
    ]),
  });
  assert.deepEqual(t.map((x) => x.type), ["rocher", "chemin", "sentier", "terre"]);
});
