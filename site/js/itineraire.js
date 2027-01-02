// Modèle d'un circuit en cours de dessin : points de passage, tronçons, annulation. Sans affichage.
import { completerAltitudes, decoder, denivele, distance, encoder, simplifier } from "./gpx.js";
import { densifier, RESEAUX, SansChemin } from "./aimant.js";

const HISTOIRE_MAX = 200;
const LISSAGE = 40; // mètres : efface les à-coups du relief à flanc de coteau
const PAS_IMPORT = 1000; // mètres entre deux points de passage d'une trace importée

let numero = 0;
/** « tolerance » : distance, en mètres, dans laquelle le point peut être attiré par un chemin. */
export const creerPoint = ({ lat, lon }, tolerance = 60) => ({ id: ++numero, lat, lon, tolerance });

/** Moyenne pondérée des altitudes voisines. */
export function lisser(points, rayon = LISSAGE) {
  if (points.some((p) => p.ele === null)) return points;
  let m = 0;
  const d = points.map((p, i) => (i ? (m += distance(points[i - 1], p)) : 0));
  let debut = 0;
  return points.map((p, i) => {
    while (d[i] - d[debut] >= rayon) debut++;
    let somme = 0;
    let poids = 0;
    for (let k = debut; k < points.length && d[k] - d[i] < rayon; k++) {
      const w = 1 - Math.abs(d[k] - d[i]) / rayon;
      somme += w * points[k].ele;
      poids += w;
    }
    return { ...p, ele: somme / poids };
  });
}

/**
 * Un état est { points, liens } : liens[i] relie points[i] à points[i + 1].
 * Lien : { mode: "aimant" | "osm" | "droit" } (voir RESEAUX) ou { mode: "fixe", trace } pour un tracé importé.
 * Les états ne sont jamais modifiés, ce qui rend l'annulation immédiate.
 *
 * « suivre(a, b, mode) » et « mesurer(points) » sont les services ; « changer() » est appelé à chaque évolution.
 */
export function creerItineraire({ suivre, mesurer, changer }) {
  let etat = { points: [], liens: [] };
  let passe = [];
  let futur = [];
  const reponses = new Map(); // tronçons aimantés déjà demandés
  const droites = new Map();
  const attires = new Map(); // id du point → position sur le chemin
  const mesures = new WeakSet();
  let mesureEnCours = false;
  let altitudesEnPanne = false;

  const position = (p) => attires.get(p.id) ?? p;
  const cle = (a, b, l) => `${l.mode}:${a.id}:${b.id}`;

  function ligneDroite(a, b) {
    const [p, q] = [position(a), position(b)];
    const k = `${p.lat},${p.lon}|${q.lat},${q.lon}`;
    if (!droites.has(k)) {
      droites.set(k, densifier([{ lat: p.lat, lon: p.lon, ele: null }, { lat: q.lat, lon: q.lon, ele: null }]));
    }
    return droites.get(k);
  }

  /** Tronçons affichables : { lien, statut: "ok" | "attente" | "loin" | "panne", points }. */
  function troncons() {
    return etat.liens.map((lien, i) => {
      const [a, b] = [etat.points[i], etat.points[i + 1]];
      if (lien.mode === "fixe") return { lien, statut: "ok", points: lien.trace };
      if (lien.mode === "droit") return { lien, statut: "ok", points: ligneDroite(a, b) };
      const r = reponses.get(cle(a, b, lien));
      if (r?.statut === "ok") return { lien, statut: "ok", points: r.points };
      return { lien, statut: r?.statut ?? "attente", points: ligneDroite(a, b) };
    });
  }

  async function resoudre(a, b, lien) {
    const k = cle(a, b, lien);
    if (reponses.has(k)) return;
    const retour = reponses.get(cle(b, a, lien));
    if (retour?.statut === "ok") {
      const points = [...retour.points].reverse();
      if (mesures.has(retour.points)) mesures.add(points);
      reponses.set(k, { statut: "ok", points });
      return;
    }
    reponses.set(k, { statut: "attente" });
    try {
      const points = densifier(await suivre(position(a), position(b), lien.mode));
      const trop = (p, q) => distance(position(p), q) > Math.max(p.tolerance, 30);
      if (trop(a, points[0]) || trop(b, points.at(-1))) throw new SansChemin();
      if (!attires.has(a.id)) attires.set(a.id, points[0]);
      if (!attires.has(b.id)) attires.set(b.id, points.at(-1));
      reponses.set(k, { statut: "ok", points });
    } catch (e) {
      reponses.set(k, { statut: e instanceof SansChemin ? "loin" : "panne" });
    }
    actualiser();
  }

  async function mesurerRelief() {
    if (mesureEnCours || altitudesEnPanne || !etat.liens.length) return;
    const liste = troncons();
    if (liste.some((t) => t.statut === "attente")) return;
    // Une trace importée garde ses propres altitudes.
    const aFaire = [...new Set(liste.filter((t) => t.lien.mode !== "fixe" || t.points[0].ele === null).map((t) => t.points))]
      .filter((p) => !mesures.has(p));
    if (!aFaire.length) return;
    mesureEnCours = true;
    try {
      await mesurer(aFaire.flat());
    } catch {
      altitudesEnPanne = true;
    }
    if (!altitudesEnPanne) for (const p of aFaire) mesures.add(p);
    mesureEnCours = false;
    actualiser();
  }

  function actualiser() {
    etat.liens.forEach((l, i) => { if (l.mode in RESEAUX) resoudre(etat.points[i], etat.points[i + 1], l); });
    mesurerRelief();
    changer();
  }

  function appliquer(nouveau) {
    passe.push(etat);
    if (passe.length > HISTOIRE_MAX) passe.shift();
    futur = [];
    etat = nouveau;
    altitudesEnPanne = false;
    actualiser();
  }

  const boucle = () => etat.points.length > 2 && etat.points[0].id === etat.points.at(-1).id;
  /** Un lien importé ne vaut qu'entre ses deux points d'origine. */
  const refaire = (lien, mode) => (lien.mode === "fixe" ? { mode } : lien);

  return {
    get points() { return etat.points.map((p) => ({ id: p.id, lat: position(p).lat, lon: position(p).lon })); },
    get peutAnnuler() { return passe.length > 0; },
    get peutRetablir() { return futur.length > 0; },
    get estBoucle() { return boucle(); },
    get occupe() { return mesureEnCours || troncons().some((t) => t.statut === "attente"); },
    get altitudesEnPanne() { return altitudesEnPanne; },
    troncons,

    ajouter(p, mode) {
      appliquer({
        points: [...etat.points, creerPoint(p, p.tolerance)],
        liens: etat.points.length ? [...etat.liens, { mode }] : [],
      });
    },
    /** Repasse par un point déjà posé. */
    repasser(i, mode) {
      if (i === etat.points.length - 1) return;
      appliquer({ points: [...etat.points, etat.points[i]], liens: [...etat.liens, { mode }] });
    },
    inserer(i, p, mode) {
      const points = [...etat.points];
      points.splice(i + 1, 0, creerPoint(p, p.tolerance));
      const lien = refaire(etat.liens[i], mode);
      const liens = [...etat.liens];
      liens.splice(i, 1, lien, lien);
      appliquer({ points, liens });
    },
    deplacer(i, p, mode) {
      const n = etat.points.length - 1;
      const nouveau = creerPoint(p, p.tolerance);
      const touche = new Set(boucle() && (i === 0 || i === n) ? [0, n] : [i]);
      appliquer({
        points: etat.points.map((x, k) => (touche.has(k) ? nouveau : x)),
        liens: etat.liens.map((l, k) => (touche.has(k) || touche.has(k + 1) ? refaire(l, mode) : l)),
      });
    },
    supprimer(i, mode) {
      const points = etat.points.filter((_, k) => k !== i);
      const liens = [...etat.liens];
      if (i === 0) liens.shift();
      else if (i === etat.points.length - 1) liens.pop();
      else liens.splice(i - 1, 2, refaire(liens[i - 1], mode));
      // Un aller-retour dont on retire le bout laisserait deux fois le même point à la suite.
      for (let k = points.length - 1; k > 0; k--) {
        if (points[k].id === points[k - 1].id) { points.splice(k, 1); liens.splice(k - 1, 1); }
      }
      appliquer({ points, liens });
    },
    fermer(mode) { if (!boucle() && etat.points.length > 1) this.repasser(0, mode); },
    allerRetour() {
      if (etat.points.length < 2) return;
      appliquer({
        points: [...etat.points, ...etat.points.slice(0, -1).reverse()],
        liens: [...etat.liens, ...inverserLiens(etat.liens)],
      });
    },
    inverser() { appliquer({ points: [...etat.points].reverse(), liens: inverserLiens(etat.liens) }); },
    vider() { appliquer({ points: [], liens: [] }); },
    annuler() {
      if (!passe.length) return;
      futur.push(etat);
      etat = passe.pop();
      actualiser();
    },
    retablir() {
      if (!futur.length) return;
      passe.push(etat);
      etat = futur.pop();
      actualiser();
    },
    /** Redemande ce qui a échoué à cause du réseau. */
    reessayer() {
      for (const [k, r] of reponses) if (r.statut === "panne") reponses.delete(k);
      altitudesEnPanne = false;
      actualiser();
    },

    /** Remplace le circuit par une trace existante, découpée pour pouvoir la retoucher. */
    importer(trace) {
      const tous = densifier(decoder(trace));
      const coupes = [0];
      let m = 0;
      let total = 0;
      for (let i = 1; i < tous.length; i++) total += distance(tous[i - 1], tous[i]);
      const pas = Math.max(PAS_IMPORT, total / 40);
      let prochain = pas;
      for (let i = 1; i < tous.length - 1; i++) {
        m += distance(tous[i - 1], tous[i]);
        if (m >= prochain && total - m > pas / 2) { coupes.push(i); prochain = m + pas; }
      }
      coupes.push(tous.length - 1);
      const points = coupes.map((i) => creerPoint(tous[i]));
      if (points.length > 2 && distance(points[0], points.at(-1)) < 1) points[points.length - 1] = points[0];
      const liens = coupes.slice(1).map((fin, k) => {
        return { mode: "fixe", trace: tous.slice(coupes[k], fin + 1) };
      });
      appliquer({ points, liens });
    },

    /** Le circuit fini : { distance, dplus, dmoins, trace }, ou null s'il est trop court. */
    circuit() {
      const suite = [];
      for (const t of troncons()) {
        for (const p of t.points) {
          const d = suite.at(-1);
          if (!d || d.lat !== p.lat || d.lon !== p.lon) suite.push(p);
        }
      }
      if (suite.length < 2) return null;
      let m = 0;
      for (let i = 1; i < suite.length; i++) m += distance(suite[i - 1], suite[i]);
      if (m < 100) return null;
      const points = lisser(completerAltitudes(suite));
      const d = points[0].ele === null ? null : denivele(points.map((p) => p.ele));
      return { distance: Math.round(m), dplus: d?.plus ?? null, dmoins: d?.moins ?? null, trace: encoder(simplifier(points)) };
    },

    /** Brouillon enregistrable : les tronçons déjà calculés ne seront pas redemandés. */
    exporter() {
      const rang = new Map();
      const points = [];
      for (const p of etat.points) {
        if (rang.has(p.id)) continue;
        rang.set(p.id, points.length);
        points.push([position(p).lat, position(p).lon, p.tolerance]);
      }
      return {
        points,
        suite: etat.points.map((p) => rang.get(p.id)),
        liens: troncons().map((t) => ({
          mode: t.lien.mode,
          trace: t.statut === "ok" && t.lien.mode !== "droit" ? encoder(completerAltitudes(t.points)) : null,
        })),
      };
    },
    restaurer(b) {
      const points = b.points.map(([lat, lon, tolerance]) => creerPoint({ lat, lon }, tolerance));
      const suite = b.suite.map((i) => points[i]);
      if (suite.some((p) => !p) || b.liens.length !== Math.max(0, suite.length - 1)) throw new Error("Brouillon illisible");
      const liens = b.liens.map(({ mode, trace }, i) => {
        if (!trace) return { mode };
        const lus = decoder(trace);
        if (mode === "fixe") return { mode, trace: lus };
        if (lus[0].ele !== null) mesures.add(lus);
        attires.set(suite[i].id, lus[0]);
        attires.set(suite[i + 1].id, lus.at(-1));
        reponses.set(cle(suite[i], suite[i + 1], { mode }), { statut: "ok", points: lus });
        return { mode };
      });
      etat = { points: suite, liens };
      actualiser();
    },
  };
}

function inverserLiens(liens) {
  return [...liens].reverse().map((l) => (l.mode === "fixe" ? { ...l, trace: [...l.trace].reverse() } : l));
}
