import test from "node:test";
import assert from "node:assert/strict";
import { DOMParser } from "@xmldom/xmldom";
import { decoder, denivele, distance, encoder, lireGpx, simplifier, versGpx } from "../site/js/gpx.js";

const lire = (corps) =>
  lireGpx(`<gpx xmlns="http://www.topografix.com/GPX/1/1">${corps}</gpx>`, DOMParser);
const pt = (lat, lon, ele, b = "trkpt") =>
  `<${b} lat="${lat}" lon="${lon}">${ele === undefined ? "" : `<ele>${ele}</ele>`}</${b}>`;

test("distance : un degré de latitude vaut environ 111,2 km", () => {
  assert.ok(Math.abs(distance({ lat: 45, lon: 5 }, { lat: 46, lon: 5 }) - 111195) < 5);
});

test("dénivelé : ignore le bruit et garde les sommets exacts", () => {
  assert.deepEqual(denivele([100, 102, 99, 101, 100]), { plus: 0, moins: 0 });
  assert.deepEqual(denivele([100, 150, 148, 203, 100, 110]), { plus: 113, moins: 103 });
});

test("codage : aller-retour fidèle, avec et sans altitude", () => {
  const avec = [{ lat: 45.12345, lon: -0.5, ele: 1200 }, { lat: -45.1, lon: 179.99999, ele: -3 }];
  const sans = avec.map((p) => ({ ...p, ele: null }));
  assert.deepEqual(decoder(encoder(avec)), avec);
  assert.deepEqual(decoder(encoder(sans)), sans);
});

test("GPX : nom, distance, dénivelé", () => {
  const c = lire(`<trk><name> Tour du lac </name><trkseg>${pt(45, 5, 200)}${pt(45.01, 5, 350)}${pt(45.02, 5, 250)}</trkseg></trk>`);
  assert.equal(c.nom, "Tour du lac");
  assert.ok(Math.abs(c.distance - 2224) <= 1);
  assert.deepEqual([c.dplus, c.dmoins], [150, 100]);
});

test("GPX : le saut entre deux segments ne compte pas dans la distance", () => {
  const s = (a) => `<trkseg>${pt(a, 5, 0)}${pt(a + 0.01, 5, 0)}</trkseg>`;
  assert.ok(Math.abs(lire(`<trk>${s(45)}${s(46)}</trk>`).distance - 2224) <= 1);
});

test("GPX : itinéraire (rte) et altitudes absentes", () => {
  const c = lire(`<rte><name>R</name>${pt(45, 5, undefined, "rtept")}${pt(45.01, 5, undefined, "rtept")}</rte>`);
  assert.equal(c.dplus, null);
  assert.equal(decoder(c.trace)[0].ele, null);
});

test("GPX : fichiers refusés avec un message clair", () => {
  assert.throws(() => lireGpx("bonjour", DOMParser), /pas un GPX/);
  assert.throws(() => lireGpx("<kml/>", DOMParser), /pas un GPX/);
  assert.throws(() => lire('<wpt lat="45" lon="5"/>'), /aucune trace/);
});

test("simplification : respecte le plafond et garde le sommet", () => {
  const pts = Array.from({ length: 30000 }, (_, i) => ({
    lat: 45 + i * 1e-5 + Math.sin(i) * 1e-4,
    lon: 5 + Math.cos(i / 50) * 0.01,
    ele: i === 12345 ? 3000 : 500,
  }));
  const s = simplifier(pts);
  assert.ok(s.length <= 4000);
  assert.ok(s.some((p) => p.ele === 3000));
  assert.ok(encoder(s).length < 60000);
});

test("export : le GPX téléchargé se relit à l'identique", () => {
  const c = lire(`<trk><name>A &amp; B</name><trkseg>${pt(45, 5, 200)}${pt(45.01, 5.02, 350)}</trkseg></trk>`);
  const r = lireGpx(versGpx(c.nom, c.trace), DOMParser);
  assert.deepEqual(r, c);
});
