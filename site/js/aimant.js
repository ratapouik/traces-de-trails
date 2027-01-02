// Services de l'éditeur : suivre les chemins entre deux points, altitudes, recherche de lieux.
import { distance } from "./gpx.js";

const EN_MEME_TEMPS = 3;
const POINTS_PAR_DEMANDE = 2000; // l'IGN en accepte 5000 ; au-delà de 2000, la réponse se fait attendre
const ECART_ALTITUDES = 25; // mètres entre deux altitudes demandées

/** Aucun chemin ne relie les deux points : inutile de réessayer. */
export class SansChemin extends Error {}

const patienter = (ms) => new Promise((ok) => setTimeout(ok, ms));

let enCours = 0;
const attente = [];
async function aSonTour(action) {
  if (enCours >= EN_MEME_TEMPS) await new Promise((ok) => attente.push(ok));
  else enCours++;
  try {
    return await action();
  } finally {
    const suivant = attente.shift();
    if (suivant) suivant(); // la place passe directement au suivant
    else enCours--;
  }
}

const REPRISES = [800, 2500]; // attentes avant un nouvel essai, en millisecondes

/** Requête avec délai, reprise si le service est saturé ou si la connexion est coupée. */
async function demander(url, options, delai) {
  for (let essai = 0; ; essai++) {
    const dernier = essai === REPRISES.length;
    try {
      const r = await fetch(url, { ...options, signal: AbortSignal.timeout(delai) });
      if (dernier || ![429, 500, 502, 503, 504].includes(r.status)) return r;
    } catch (e) {
      if (dernier || e.name === "TimeoutError") throw e;
    }
    await patienter(REPRISES[essai]);
  }
}

const lonlat = (p) => `${p.lon.toFixed(6)},${p.lat.toFixed(6)}`;

/** Réseaux de chemins : « url » prépare la demande, « lire » rend la ligne [[lon, lat, altitude?]]. */
export const RESEAUX = {
  aimant: {
    nom: "IGN", fond: "Plan IGN",
    url: (a, b, { itineraire }) => `${itineraire}?${new URLSearchParams({
      resource: "bdtopo-valhalla", profile: "pedestrian", optimization: "shortest",
      start: lonlat(a), end: lonlat(b), getSteps: "false", getBbox: "false", geometryFormat: "geojson",
    })}`,
    lire: (r) => r.geometry?.coordinates,
  },
  osm: {
    nom: "OpenStreetMap", fond: "OpenStreetMap",
    url: (a, b, { geoapify }) => `${geoapify.url}?${new URLSearchParams({
      waypoints: `lonlat:${lonlat(a)}|lonlat:${lonlat(b)}`, mode: "hike", details: "elevation", apiKey: geoapify.cle,
    })}`,
    lire: (r) => {
      const { geometry, properties } = r.features?.[0] ?? {};
      const ligne = geometry?.type === "MultiLineString" ? geometry.coordinates[0] : geometry?.coordinates;
      const altitudes = properties?.legs?.[0]?.elevation;
      return altitudes?.length === ligne?.length ? ligne?.map(([lon, lat], i) => [lon, lat, altitudes[i]]) : ligne;
    },
  },
};

/** Renvoie les points du chemin entre a et b. Lève SansChemin s'il n'y en a pas. */
export function suivre(a, b, reseau, config) {
  const { nom, url, lire } = RESEAUX[reseau];
  return aSonTour(async () => {
    const r = await demander(url(a, b, config), {}, 15000);
    // Les services répondent 400 ou 404 quand un point est hors réseau ou que rien ne relie les deux.
    if ([400, 404].includes(r.status)) throw new SansChemin();
    if (!r.ok) throw new Error(`Chemins ${nom} : ${r.status}`);
    const ligne = lire(await r.json()) ?? [];
    if (!ligne.length) throw new SansChemin();
    const points = ligne.map(([lon, lat, ele]) => ({ lat, lon, ele: Number.isFinite(ele) ? ele : null }));
    return points.length > 1 ? points : [points[0], { ...points[0] }];
  });
}

/** Ajoute des points intermédiaires pour que le relief soit lu régulièrement. */
export function densifier(points, pas = ECART_ALTITUDES) {
  const resultat = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    const n = Math.min(2000, Math.ceil(distance(a, b) / pas));
    for (let k = 1; k < n; k++) {
      const t = k / n;
      resultat.push({
        lat: a.lat + t * (b.lat - a.lat), lon: a.lon + t * (b.lon - a.lon),
        ele: a.ele === null || b.ele === null ? null : a.ele + t * (b.ele - a.ele),
      });
    }
    resultat.push(b);
  }
  return resultat;
}

/** Remplit l'altitude des points. Hors de France, l'IGN ne répond rien : l'altitude connue est gardée. */
export async function mesurerAltitudes(points, config) {
  for (let i = 0; i < points.length; i += POINTS_PAR_DEMANDE) {
    const lot = points.slice(i, i + POINTS_PAR_DEMANDE);
    const r = await demander(config.altitudes, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lon: lot.map((p) => p.lon.toFixed(6)).join("|"), lat: lot.map((p) => p.lat.toFixed(6)).join("|"),
        resource: "ign_rge_alti_wld", delimiter: "|", indent: "false", measures: "false", zonly: "true",
      }),
    }, 30000);
    if (!r.ok) throw new Error(`Altitudes IGN : ${r.status}`);
    const { elevations } = await r.json();
    lot.forEach((p, k) => { if (elevations[k] > -1000) p.ele = elevations[k]; });
  }
}

/** Lieux portant ce nom : [{ nom, detail, lat, lon }]. */
export async function chercherLieux(texte, config) {
  const r = await demander(`${config.lieux}?${new URLSearchParams({ q: texte.slice(0, 200), index: "poi,address", limit: "8" })}`, {}, 10000);
  if (!r.ok) throw new Error("La recherche de lieux ne répond pas. Réessayez, ou déplacez la carte à la main.");
  const premier = (v) => (Array.isArray(v) ? v[0] : v) ?? "";
  return (await r.json()).features.map(({ geometry, properties: p }) => ({
    nom: p.label ?? p.toponym ?? premier(p.name),
    detail: p.label ? p.context ?? "" : [premier(p.category), premier(p.city), premier(p.postcode)].filter(Boolean).join(" · "),
    lon: geometry.coordinates[0], lat: geometry.coordinates[1],
  }));
}
