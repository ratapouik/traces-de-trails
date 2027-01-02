import test from "node:test";
import assert from "node:assert/strict";
import { creerItineraire, lisser } from "../site/js/itineraire.js";
import { SansChemin } from "../site/js/aimant.js";
import { decoder } from "../site/js/gpx.js";

// Réseau fictif : tous les chemins passent sur la latitude arrondie au millième.
const sur = (p) => ({ lat: Math.round(p.lat * 1000) / 1000, lon: p.lon, ele: null });
function banc(options = {}) {
  const appels = [];
  const it = creerItineraire({
    suivre: async (a, b) => { appels.push(1); if (options.echec) throw options.echec; return [sur(a), sur(b)]; },
    mesurer: async (points) => { for (const p of points) p.ele = 500 + (p.lon - 5) * 10000; },
    changer() {},
  });
  const calme = async () => { do await new Promise((ok) => setTimeout(ok, 1)); while (it.occupe); };
  return { it, appels, options, calme };
}
const A = { lat: 45.0003, lon: 5, tolerance: 60 };
const B = { lat: 45.0102, lon: 5.01, tolerance: 60 };
const C = { lat: 45.0201, lon: 5.02, tolerance: 60 };

test("les points sont attirés par le chemin et le circuit est mesuré", async () => {
  const { it, calme } = banc();
  it.ajouter(A, "aimant"); it.ajouter(B, "aimant");
  await calme();
  assert.deepEqual(it.points.map((p) => p.lat), [45, 45.01]);
  const c = it.circuit();
  assert.ok(c.distance > 1300 && c.distance < 1400);
  assert.ok(c.dplus >= 95 && c.dplus <= 100, String(c.dplus));
  assert.ok(Number.isInteger(c.distance) && c.dmoins === 0);
});

test("annuler et rétablir ne redemandent rien au service", async () => {
  const { it, appels, calme } = banc();
  it.ajouter(A, "aimant"); it.ajouter(B, "aimant"); it.ajouter(C, "aimant");
  await calme();
  it.annuler(); it.annuler(); it.retablir(); it.retablir();
  await calme();
  assert.equal(appels.length, 2);
  assert.equal(it.points.length, 3);
  assert.equal(it.peutRetablir, false);
});

test("l'aller-retour réutilise l'aller et double la distance", async () => {
  const { it, appels, calme } = banc();
  it.ajouter(A, "aimant"); it.ajouter(B, "aimant"); it.ajouter(C, "aimant");
  await calme();
  const aller = it.circuit();
  it.allerRetour();
  await calme();
  const tout = it.circuit();
  assert.equal(appels.length, 2);
  assert.ok(Math.abs(tout.distance - 2 * aller.distance) <= 2);
  assert.ok(Math.abs(tout.dplus - tout.dmoins) <= 1);
});

test("déplacer le départ d'une boucle la garde fermée", async () => {
  const { it, calme } = banc();
  it.ajouter(A, "aimant"); it.ajouter(B, "aimant"); it.ajouter(C, "aimant"); it.fermer("aimant");
  await calme();
  it.deplacer(0, { lat: 45.0052, lon: 5.001, tolerance: 60 }, "aimant");
  await calme();
  assert.ok(it.estBoucle);
  const pts = decoder(it.circuit().trace);
  assert.deepEqual([pts[0].lat, pts[0].lon], [pts.at(-1).lat, pts.at(-1).lon]);
});

test("supprimer le bout d'un aller-retour ne laisse pas de doublon", async () => {
  const { it, calme } = banc();
  it.ajouter(A, "aimant"); it.ajouter(B, "aimant"); it.ajouter(C, "aimant"); it.allerRetour();
  it.supprimer(2, "aimant");
  await calme();
  assert.equal(it.points.length, 3);
  assert.equal(it.troncons().length, 2);
});

test("trop loin d'un chemin ou service en panne : ligne droite, puis nouvel essai", async () => {
  const loin = banc();
  loin.it.ajouter({ ...A, lat: 45.0004, tolerance: 20 }, "aimant"); // 44 m du chemin
  loin.it.ajouter(B, "aimant");
  await loin.calme();
  assert.equal(loin.it.troncons()[0].statut, "loin");
  assert.ok(loin.it.circuit().distance > 1000);

  const { it, options, calme } = banc({ echec: new Error("réseau") });
  it.ajouter(A, "aimant"); it.ajouter(B, "aimant");
  await calme();
  assert.equal(it.troncons()[0].statut, "panne");
  options.echec = null;
  it.reessayer();
  await calme();
  assert.equal(it.troncons()[0].statut, "ok");

  options.echec = new SansChemin();
  it.ajouter(C, "aimant");
  await calme();
  assert.equal(it.troncons()[1].statut, "loin");
});

test("une trace importée garde ses altitudes et se retouche par morceaux", async () => {
  const source = banc();
  source.it.ajouter(A, "droit"); source.it.ajouter({ lat: 45.0003, lon: 5.06, tolerance: 60 }, "droit");
  await source.calme();
  const avant = source.it.circuit();
  const { it, appels, calme } = banc();
  it.importer(avant.trace);
  await calme();
  assert.ok(it.points.length >= 4);
  assert.equal(appels.length, 0);
  const apres = it.circuit();
  assert.ok(Math.abs(apres.distance - avant.distance) <= 2 && Math.abs(apres.dplus - avant.dplus) <= 2);
  it.deplacer(1, { lat: 45.004, lon: 5.012, tolerance: 60 }, "aimant");
  await calme();
  assert.equal(appels.length, 2);
  assert.deepEqual(it.troncons().slice(0, 3).map((t) => t.lien.mode), ["aimant", "aimant", "fixe"]);
});

test("le brouillon se restaure à l'identique, sans rien redemander", async () => {
  const { it, calme } = banc();
  it.ajouter(A, "aimant"); it.ajouter(B, "droit"); it.ajouter(C, "aimant"); it.fermer("aimant");
  await calme();
  const copie = banc();
  copie.it.restaurer(JSON.parse(JSON.stringify(it.exporter())));
  await copie.calme();
  assert.equal(copie.appels.length, 0);
  assert.ok(copie.it.estBoucle);
  assert.ok(Math.abs(copie.it.circuit().distance - it.circuit().distance) <= 3);
});

test("le lissage efface le bruit sans toucher une pente régulière", () => {
  const ligne = (f) => Array.from({ length: 101 }, (_, i) => ({ lat: 45 + i * 0.0001, lon: 5, ele: f(i) }));
  const pente = lisser(ligne((i) => i));
  assert.ok(Math.abs(pente[50].ele - 50) < 0.01);
  const bruit = lisser(ligne((i) => 100 + (i % 2 ? 6 : 0)));
  assert.ok(Math.max(...bruit.slice(5, 95).map((p) => p.ele)) - Math.min(...bruit.slice(5, 95).map((p) => p.ele)) < 1.5);
});
