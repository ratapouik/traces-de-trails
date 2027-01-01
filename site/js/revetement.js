// Type de revêtement le long d'une trace, d'après les chemins d'OpenStreetMap (service Overpass).
import { simplifier } from "./gpx.js";
import { pointA } from "./pentes.js";

export const REVETEMENTS = {
  dur: { nom: "Goudron, béton, pavés", couleur: "#5b4bb5" },
  gravier: { nom: "Gravier, stabilisé", couleur: "#e0a100" },
  terre: { nom: "Terre, herbe", couleur: "#2e8b3a" },
  rocher: { nom: "Rocher, pierres", couleur: "#c2418a" },
  imprecis: { nom: "Chemin sans revêtement précisé", couleur: "#9aa69f" },
  absent: { nom: "Aucun chemin OSM à proximité", couleur: "#dfe4df" },
};

const SURFACES = {
  dur: "paved asphalt chipseal concrete paving_stones sett unhewn_cobblestone cobblestone bricks metal metal_grid wood tiles resin_bound grass_paver",
  gravier: "compacted fine_gravel gravel pebblestone shells",
  terre: "unpaved ground dirt earth mud laterite grass sand woodchips clay snow",
  rocher: "rock stone bare_rock scree stepping_stones",
};
const PAR_SURFACE = new Map(Object.entries(SURFACES).flatMap(([type, v]) => v.split(" ").map((s) => [s, type])));
const ROUTES = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|cycleway)(_link)?$/;

/** Attributs OSM → { type, deduit }. « deduit » : pas de revêtement saisi, estimé d'après la voie. */
export function classer(tags) {
  const surface = tags.surface?.split(";")[0].split(":")[0].trim();
  if (PAR_SURFACE.has(surface)) return { type: PAR_SURFACE.get(surface), deduit: false };
  const qualite = { grade1: "dur", grade2: "gravier", grade3: "gravier", grade4: "terre", grade5: "terre" }[tags.tracktype];
  if (qualite) return { type: qualite, deduit: true };
  if (ROUTES.test(tags.highway)) return { type: "dur", deduit: true };
  return { type: "imprecis", deduit: false };
}

const RAYON = 25; // mètres : au-delà, le chemin n'est pas celui de la trace
const PAS = 20;
const COURT = 60; // une bascule plus courte est presque toujours une erreur de rattachement

export function requete(points) {
  const ligne = simplifier(points.map((p) => ({ ...p, ele: null })), 400);
  const coords = ligne.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(",");
  return `[out:json][timeout:40];way[highway](around:${RAYON + 10},${coords});out geom;`;
}

/** Rattache la trace aux chemins OSM. Renvoie des tronçons { debut, fin, type, deduit }. */
export function rattacher(points, chemins) {
  const ky = 111195;
  const kx = ky * Math.cos((points[0].lat * Math.PI) / 180);
  const plan = (p) => [p.lon * kx, p.lat * ky];
  const MAILLE = 100;
  const grille = new Map();
  for (const c of chemins) {
    if (!c.geometry || !c.tags) continue;
    const classe = classer(c.tags);
    const pts = c.geometry.filter(Boolean).map(plan);
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const seg = { a, b, id: c.id, classe };
      const borne = (k, f) => Math.floor((f(a[k], b[k]) + (f === Math.min ? -RAYON : RAYON)) / MAILLE);
      for (let x = borne(0, Math.min); x <= borne(0, Math.max); x++) {
        for (let y = borne(1, Math.min); y <= borne(1, Math.max); y++) {
          const cle = `${x},${y}`;
          if (!grille.has(cle)) grille.set(cle, []);
          grille.get(cle).push(seg);
        }
      }
    }
  }

  const total = points.at(-1).m;
  const nb = Math.max(1, Math.ceil(total / PAS));
  let precedent = null;
  const troncons = [];
  const ajouter = (t) => {
    const d = troncons.at(-1);
    if (d && d.type === t.type && d.deduit === t.deduit) d.fin = t.fin;
    else troncons.push(t);
  };
  for (let i = 0; i < nb; i++) {
    const debut = (i / nb) * total;
    const fin = ((i + 1) / nb) * total;
    const [p0, p, p1] = [debut, (debut + fin) / 2, fin].map((m) => plan(pointA(points, m)));
    const dir = [p1[0] - p0[0], p1[1] - p0[1]];
    const ld = Math.hypot(...dir) || 1;
    let meilleur = null;
    for (const seg of grille.get(`${Math.floor(p[0] / MAILLE)},${Math.floor(p[1] / MAILLE)}`) ?? []) {
      const v = [seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]];
      const l2 = v[0] ** 2 + v[1] ** 2;
      if (!l2) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - seg.a[0]) * v[0] + (p[1] - seg.a[1]) * v[1]) / l2));
      const d = Math.hypot(p[0] - seg.a[0] - t * v[0], p[1] - seg.a[1] - t * v[1]);
      if (d > RAYON) continue;
      const cos = Math.abs(dir[0] * v[0] + dir[1] * v[1]) / (ld * Math.sqrt(l2));
      // Un chemin simplement croisé est pénalisé ; le chemin déjà suivi est favorisé.
      const cout = d + 20 * (1 - cos) - (seg.id === precedent ? 6 : 0);
      if (!meilleur || cout < meilleur.cout) meilleur = { cout, seg };
    }
    precedent = meilleur?.seg.id ?? null;
    ajouter({ debut, fin, ...(meilleur?.seg.classe ?? { type: "absent", deduit: false }) });
  }

  // Absorbe les bascules très courtes dans le tronçon qui précède.
  const lisses = [];
  for (const t of troncons) {
    const d = lisses.at(-1);
    if (d && (t.fin - t.debut < COURT || (d.type === t.type && d.deduit === t.deduit))) d.fin = t.fin;
    else lisses.push({ ...t });
  }
  return lisses;
}

/** Longueur par type, du plus long au plus court, avec la part déduite. */
export function bilan(troncons) {
  const total = troncons.at(-1).fin;
  const somme = new Map();
  let deduit = 0;
  for (const t of troncons) {
    somme.set(t.type, (somme.get(t.type) ?? 0) + t.fin - t.debut);
    if (t.deduit) deduit += t.fin - t.debut;
  }
  return {
    types: [...somme].map(([type, metres]) => ({ type, metres, part: metres / total })).sort((a, b) => b.metres - a.metres),
    deduit: deduit / total,
  };
}

/** Type dominant entre deux distances. */
export function dominant(troncons, debut, fin) {
  const somme = new Map();
  for (const t of troncons) {
    const l = Math.min(fin, t.fin) - Math.max(debut, t.debut);
    if (l > 0) somme.set(t.type, (somme.get(t.type) ?? 0) + l);
  }
  return [...somme].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "absent";
}

// Forme compacte enregistrée avec le circuit : « g1250e » = gravier jusqu'à 1 250 m, estimé.
const CODES = { dur: "d", gravier: "g", terre: "t", rocher: "r", imprecis: "i", absent: "a" };
const TYPES = Object.fromEntries(Object.entries(CODES).map(([type, code]) => [code, type]));

export const coderTroncons = (troncons) =>
  troncons.map((t) => `${CODES[t.type]}${Math.round(t.fin)}${t.deduit ? "e" : ""}`).join(",");

/** Renvoie null si le texte n'est pas exploitable. */
export function decoderTroncons(texte, total) {
  const troncons = [];
  let debut = 0;
  for (const morceau of (texte ?? "").split(",")) {
    const m = /^([dgtria])(\d+)(e?)$/.exec(morceau);
    if (!m || Number(m[2]) < debut) return null;
    const fin = Math.min(total, Number(m[2]));
    troncons.push({ debut, fin, type: TYPES[m[1]], deduit: m[3] === "e" });
    debut = fin;
  }
  troncons.at(-1).fin = total;
  return troncons;
}

// Le service public est souvent saturé quelques secondes : on insiste un peu, sans le harceler.
const ATTENTES = [4, 8, 12, 16];
const patienter = (secondes) => new Promise((ok) => setTimeout(ok, secondes * 1000));

async function interroger(points, serveur) {
  for (let essai = 0; ; essai++) {
    const r = await fetch(serveur, {
      method: "POST",
      body: new URLSearchParams({ data: requete(points) }),
      signal: AbortSignal.timeout(60000),
    });
    if (r.ok) {
      const donnees = await r.json();
      // Overpass signale un dépassement de temps par une remarque, avec un résultat incomplet.
      if (/error/i.test(donnees.remark ?? "")) throw new Error(donnees.remark);
      return donnees.elements;
    }
    if (![429, 502, 503, 504].includes(r.status) || essai === ATTENTES.length) throw new Error(`Overpass : ${r.status}`);
    await patienter(ATTENTES[essai] + Math.random() * 2);
  }
}

const enCours = new Map();

/** Interroge OSM pour une trace ; les demandes simultanées ou répétées partagent le même résultat. */
export function chargerRevetement(trace, points, serveur) {
  if (!enCours.has(trace)) {
    const demande = interroger(points, serveur).then((chemins) => rattacher(points, chemins)).catch((e) => {
      console.warn(e);
      enCours.delete(trace);
      throw new Error("Le service OpenStreetMap est saturé ou ne répond pas pour le moment.");
    });
    enCours.set(trace, demande);
  }
  return enCours.get(trace);
}
