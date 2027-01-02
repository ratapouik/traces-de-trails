// Type de revêtement le long d'une trace, en combinant deux sources :
// - OpenStreetMap (service Overpass) donne le revêtement exact, mais il est rarement saisi sur les sentiers ;
// - la BD TOPO de l'IGN (France) donne partout le type de voie : route, route empierrée, chemin, sentier.
import { simplifier } from "./gpx.js";
import { pointA, portion } from "./pentes.js";

export const REVETEMENTS = {
  dur: { nom: "Goudron, béton, pavés", couleur: "#5b4bb5" },
  gravier: { nom: "Gravier, stabilisé", couleur: "#e0a100" },
  terre: { nom: "Terre, herbe", couleur: "#2e8b3a" },
  rocher: { nom: "Rocher, pierres", couleur: "#c2418a" },
  chemin: { nom: "Chemin, revêtement non précisé", couleur: "#a3aea8" },
  sentier: { nom: "Sentier, revêtement non précisé", couleur: "#5f6f67" },
  absent: { nom: "Aucun chemin connu à proximité", couleur: "#dfe4df" },
};

const SURFACES = {
  dur: "paved asphalt chipseal concrete paving_stones sett unhewn_cobblestone cobblestone bricks metal metal_grid wood tiles resin_bound grass_paver",
  gravier: "compacted fine_gravel gravel pebblestone shells",
  terre: "unpaved ground dirt earth mud laterite grass sand woodchips clay snow",
  rocher: "rock stone bare_rock scree stepping_stones",
};
const PAR_SURFACE = new Map(Object.entries(SURFACES).flatMap(([type, v]) => v.split(" ").map((s) => [s, type])));
const ROUTES = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|cycleway)(_link)?$/;

/** Attributs OSM → { type, deduit, observe }. « deduit » : revêtement non saisi, estimé d'après la voie. */
export function classer(tags) {
  const surface = tags.surface?.split(";")[0].split(":")[0].trim();
  if (PAR_SURFACE.has(surface)) return { type: PAR_SURFACE.get(surface), deduit: false };
  const qualite = { grade1: "dur", grade2: "gravier", grade3: "gravier", grade4: "terre", grade5: "terre" }[tags.tracktype];
  if (qualite) return { type: qualite, deduit: true, observe: true }; // état du sol relevé sur place
  if (ROUTES.test(tags.highway)) return { type: "dur", deduit: true };
  return { type: tags.highway === "track" ? "chemin" : "sentier", deduit: false };
}
const estVague = (c) => c.type === "chemin" || c.type === "sentier";

/** Nature d'un tronçon de la BD TOPO → { type, deduit }. */
export function classerIgn(nature) {
  if (nature === "Sentier") return { type: "sentier", deduit: false };
  if (nature === "Route empierrée") return { type: "gravier", deduit: true };
  if (/^(Route|Rond|Bretelle|Type autoroutier|Escalier)/.test(nature)) return { type: "dur", deduit: true };
  return { type: "chemin", deduit: false };
}

const RAYON = 25; // mètres : au-delà, le chemin n'est pas celui de la trace
const PAS = 20;
const COURT = 60; // une bascule plus courte est presque toujours une erreur de rattachement

export function requete(points) {
  const ligne = simplifier(points.map((p) => ({ ...p, ele: null })), 400);
  const coords = ligne.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(",");
  return `[out:json][timeout:40];way[highway](around:${RAYON + 10},${coords});out geom;`;
}

const KY = 111195; // mètres par degré de latitude

/** Prépare la recherche du chemin suivi. « chemins » : [{ id, classe, geometry: [{ lat, lon }] }]. */
function suiveur(chemins, plan) {
  const MAILLE = 100;
  const grille = new Map();
  for (const c of chemins) {
    const pts = c.geometry.map(plan);
    for (let i = 1; i < pts.length; i++) {
      const [a, b] = [pts[i - 1], pts[i]];
      const seg = { a, b, id: c.id, classe: c.classe };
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
  let precedent = null;
  return (p, dir) => {
    const ld = Math.hypot(...dir) || 1;
    let meilleur = null;
    for (const seg of grille.get(`${Math.floor(p[0] / MAILLE)},${Math.floor(p[1] / MAILLE)}`) ?? []) {
      const v = [seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]];
      const l2 = v[0] ** 2 + v[1] ** 2;
      if (!l2) continue;
      const t = Math.max(0, Math.min(1, ((p[0] - seg.a[0]) * v[0] + (p[1] - seg.a[1]) * v[1]) / l2));
      const ecart = Math.hypot(p[0] - seg.a[0] - t * v[0], p[1] - seg.a[1] - t * v[1]);
      if (ecart > RAYON) continue;
      const cos = Math.abs(dir[0] * v[0] + dir[1] * v[1]) / (ld * Math.sqrt(l2));
      // Un chemin simplement croisé est pénalisé ; le chemin déjà suivi est favorisé.
      const cout = ecart + 20 * (1 - cos) - (seg.id === precedent ? 6 : 0);
      if (!meilleur || cout < meilleur.cout) meilleur = { cout, id: seg.id, classe: seg.classe };
    }
    precedent = meilleur?.id ?? null;
    return meilleur;
  };
}

/** Revêtement exact d'OSM d'abord, sinon type de voie IGN, sinon ce qu'OSM permet d'estimer.
 *  L'état du sol relevé dans OSM (tracktype) passe devant un « chemin » IGN, qui n'en dit rien. */
function choisir(osm, ign) {
  if (osm && !osm.classe.deduit && !estVague(osm.classe)) return osm.classe;
  if (osm?.classe.observe && (!ign || estVague(ign.classe))) return osm.classe;
  // Un tronçon IGN nettement moins bien aligné que le chemin OSM est sans doute une voie voisine.
  if (ign && (!osm || ign.cout <= osm.cout + 12)) return ign.classe;
  return osm?.classe ?? { type: "absent", deduit: false };
}

/** Rattache la trace aux chemins connus. Renvoie des tronçons { debut, fin, type, deduit }. */
export function rattacher(points, { osm = [], ign = [] }) {
  const kx = KY * Math.cos((points[0].lat * Math.PI) / 180);
  const plan = (p) => [p.lon * kx, p.lat * KY];
  const suivreOsm = suiveur(osm, plan);
  const suivreIgn = suiveur(ign, plan);
  const total = points.at(-1).m;
  const nb = Math.max(1, Math.ceil(total / PAS));
  const troncons = [];
  for (let i = 0; i < nb; i++) {
    const debut = (i / nb) * total;
    const fin = ((i + 1) / nb) * total;
    const [p0, p, p1] = [debut, (debut + fin) / 2, fin].map((m) => plan(pointA(points, m)));
    const dir = [p1[0] - p0[0], p1[1] - p0[1]];
    const classe = choisir(suivreOsm(p, dir), suivreIgn(p, dir));
    const d = troncons.at(-1);
    if (d && d.type === classe.type && d.deduit === classe.deduit) d.fin = fin;
    else troncons.push({ debut, fin, type: classe.type, deduit: classe.deduit });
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
const CODES = { dur: "d", gravier: "g", terre: "t", rocher: "r", chemin: "c", sentier: "s", absent: "a" };
const TYPES = Object.fromEntries(Object.entries(CODES).map(([type, code]) => [code, type]));

export const coderTroncons = (troncons) =>
  troncons.map((t) => `${CODES[t.type]}${Math.round(t.fin)}${t.deduit ? "e" : ""}`).join(",");

/** Renvoie null si le texte n'est pas exploitable. */
export function decoderTroncons(texte, total) {
  const troncons = [];
  let debut = 0;
  for (const morceau of (texte ?? "").split(",")) {
    const m = /^([dgtrcsa])(\d+)(e?)$/.exec(morceau);
    if (!m || Number(m[2]) < debut) return null;
    const fin = Math.min(total, Number(m[2]));
    troncons.push({ debut, fin, type: TYPES[m[1]], deduit: m[3] === "e" });
    debut = fin;
  }
  troncons.at(-1).fin = total;
  return troncons;
}

// Panne passagère du service public : deux nouveaux essais, pas plus.
const ATTENTES = [4, 12];
const patienter = (secondes) => new Promise((ok) => setTimeout(ok, secondes * 1000));

// Quand le service refuse (429), chaque demande prolonge le blocage : on n'envoie plus rien avant la fin de la pause.
// Elle est gardée dans le navigateur, pour tenir aussi après un rechargement de la page.
const CLE_PAUSE = "pause-overpass";
const PAUSE = 600; // secondes, si le service ne dit pas combien de temps attendre
const PAUSE_COUPURE = 60; // le navigateur cache parfois un refus derrière une simple erreur réseau
let finPause = 0;

/** Secondes à attendre d'après la réponse : en-tête Retry-After, ou « blocked for 6.9 hours ». */
export function dureePause(entete, texte) {
  const secondes = Number(entete);
  if (secondes > 0) return secondes;
  const [, n, unite] = /blocked for ([\d.]+)\s*(second|minute|hour|day)/i.exec(texte) ?? [];
  return Number(n) * { second: 1, minute: 60, hour: 3600, day: 86400 }[unite?.toLowerCase()] || PAUSE;
}
function suspendre(secondes) {
  finPause = Date.now() + secondes * 1000;
  try { localStorage.setItem(CLE_PAUSE, String(finPause)); } catch { /* stockage bloqué : la pause tient jusqu'au rechargement */ }
}
function enPause() {
  let gardee = 0;
  try { gardee = Number(localStorage.getItem(CLE_PAUSE)) || 0; } catch { /* stockage bloqué */ }
  return Date.now() < Math.max(finPause, gardee);
}

export async function interrogerOsm(points, serveur, attentes = ATTENTES) {
  for (let essai = 0; ; essai++) {
    if (enPause()) throw new Error("Overpass : en pause après un refus");
    let r;
    try {
      r = await fetch(serveur, {
        method: "POST",
        body: new URLSearchParams({ data: requete(points) }),
        signal: AbortSignal.timeout(60000),
      });
    } catch (e) {
      suspendre(PAUSE_COUPURE);
      throw e;
    }
    if (r.ok) {
      const donnees = await r.json();
      // Overpass signale un dépassement de temps par une remarque, avec un résultat incomplet.
      if (/error/i.test(donnees.remark ?? "")) throw new Error(donnees.remark);
      return lireOsm(donnees.elements);
    }
    if (r.status === 429) suspendre(dureePause(r.headers.get("Retry-After"), await r.text().catch(() => "")));
    if (![502, 503, 504].includes(r.status) || essai === attentes.length) throw new Error(`Overpass : ${r.status}`);
    await patienter(attentes[essai] * (1 + Math.random() / 2));
  }
}

export const lireOsm = (elements) =>
  elements.filter((c) => c.geometry && c.tags).map((c) => ({ id: c.id, classe: classer(c.tags), geometry: c.geometry.filter(Boolean) }));

export const lireIgn = (objets) =>
  objets.flatMap((o) => {
    const { type, coordinates } = o.geometry ?? {};
    const lignes = type === "LineString" ? [coordinates] : type === "MultiLineString" ? coordinates : [];
    return lignes.map((l) => ({
      id: o.properties.cleabs,
      classe: classerIgn(o.properties.nature),
      geometry: l.map(([lon, lat]) => ({ lat, lon })),
    }));
  });

const MAX_IGN = 5000; // objets par réponse

async function demanderIgn(points, debut, fin, serveur) {
  const pts = portion(points, debut, fin);
  const bornes = (k) => pts.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]);
  const [s, n] = bornes("lat");
  const [o, e] = bornes("lon");
  const marge = 0.0005;
  const parametres = new URLSearchParams({
    SERVICE: "WFS", VERSION: "2.0.0", REQUEST: "GetFeature", TYPENAMES: "BDTOPO_V3:troncon_de_route",
    OUTPUTFORMAT: "application/json", SRSNAME: "EPSG:4326", COUNT: MAX_IGN, PROPERTYNAME: "cleabs,nature,geometrie",
    BBOX: [s - marge, o - marge, n + marge, e + marge].map((v) => v.toFixed(5)).join() + ",urn:ogc:def:crs:EPSG::4326",
  });
  for (let essai = 0; ; essai++) {
    try {
      // Délai court : une réponse normale prend une à deux secondes, mais certaines restent bloquées.
      const r = await fetch(`${serveur}?${parametres}`, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error(`IGN : ${r.status}`);
      const { features } = await r.json();
      if (features.length < MAX_IGN || fin - debut < 500) return lireIgn(features);
      break; // zone trop dense : on la coupe en deux
    } catch (e2) {
      if (essai === 2) throw e2;
      await patienter(1 + essai * 2);
    }
  }
  const milieu = (debut + fin) / 2;
  return [...(await demanderIgn(points, debut, milieu, serveur)), ...(await demanderIgn(points, milieu, fin, serveur))];
}

async function interrogerIgn(points, serveur) {
  const total = points.at(-1).m;
  const nb = Math.ceil(total / 5000);
  const chemins = [];
  for (let i = 0; i < nb; i++) chemins.push(...(await demanderIgn(points, (i / nb) * total, ((i + 1) / nb) * total, serveur)));
  return chemins;
}

const enCours = new Map();
/** Les demandes simultanées ou répétées partagent le même résultat ; un échec pourra être retenté. */
function partager(cle, demander) {
  if (!enCours.has(cle)) {
    enCours.set(cle, demander().catch((e) => {
      console.warn(e);
      enCours.delete(cle);
      return null;
    }));
  }
  return enCours.get(cle);
}

/**
 * Cherche le revêtement d'une trace. « provisoire » reçoit un premier résultat dès qu'une source a répondu.
 * Renvoie { troncons, manque } où « manque » nomme la source qui n'a pas répondu, ou null.
 */
export async function chargerRevetement(trace, points, { overpass, ign }, provisoire) {
  const demandes = {
    osm: partager(`osm ${trace}`, () => interrogerOsm(points, overpass)),
    ign: partager(`ign ${trace}`, () => interrogerIgn(points, ign)),
  };
  const recus = {};
  const suivi = Object.entries(demandes).map(async ([nom, demande]) => {
    recus[nom] = (await demande) ?? undefined;
    const premiere = Object.keys(recus).length === 1;
    if (premiere && recus[nom]?.length) provisoire?.(rattacher(points, recus));
  });
  await Promise.all(suivi);
  if (!recus.osm && !recus.ign) throw new Error("Ni OpenStreetMap ni l'IGN ne répondent pour le moment.");
  return {
    troncons: rattacher(points, recus),
    manque: !recus.osm ? "OpenStreetMap" : !recus.ign ? "L'IGN" : null,
  };
}
