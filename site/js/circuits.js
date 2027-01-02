// Carte, profil et chiffres d'un circuit.
import * as L from "../vendor/leaflet/leaflet-src.esm.js";
import { decoder, distance } from "./gpx.js";
import { h, s } from "./dom.js";

export { L };

const COULEURS = ["#d0245a", "#1766be", "#7b3cc2", "#c24e00", "#08756f", "#7a5c00", "#44546a", "#a3219b"];
export const couleur = (i) => COULEURS[i % COULEURS.length];
export const lettre = (i) => (i < 26 ? "" : lettre(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

const nombre = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
export const km = (m) => `${nombre.format(m / 1000)}\u00a0km`;

export function chiffres(c) {
  const ligne = (t, v, titre) => h("div", { title: titre }, h("dt", {}, t), h("dd", {}, v));
  return h("dl", { class: "chiffres" },
    ligne("Distance", km(c.distance)),
    ligne("Dénivelé +", c.dplus === null ? "inconnu" : `${nombre.format(c.dplus)} m`),
    c.dplus !== null && ligne("Km-effort", nombre.format(Math.round(c.distance / 1000 + c.dplus / 100)), "Distance + 1 km par 100 m de montée"));
}

/** Points d'une trace avec leur distance cumulée. */
export function etapes(trace) {
  let m = 0;
  return decoder(trace).map((p, i, tous) => ({ ...p, m: i ? (m += distance(tous[i - 1], p)) : 0 }));
}

const LARGEUR = 320;
const HAUTEUR = 64;

/** Profil altimétrique ; « survol » reçoit le point visé, ou null. */
export function profil(points, teinte, survol) {
  if (points[0].ele === null) return h("p", { class: "sans-profil" }, "Ce GPX ne contient pas d'altitude.");
  const alt = points.map((p) => p.ele);
  const bas = alt.reduce((a, b) => Math.min(a, b));
  const haut = alt.reduce((a, b) => Math.max(a, b));
  const total = points.at(-1).m;
  const ampleur = Math.max(haut - bas, 50);
  const x = (p) => ((p.m / total) * LARGEUR).toFixed(1);
  const y = (p) => (HAUTEUR - 3 - ((p.ele - bas) / ampleur) * (HAUTEUR - 8)).toFixed(1);
  const ligne = points.map((p) => `${x(p)},${y(p)}`).join("L");
  const repere = s("line", { y1: 0, y2: HAUTEUR, class: "repere", "vector-effect": "non-scaling-stroke", visibility: "hidden" });
  const repos = `${bas} à ${haut} m`;
  const legende = h("figcaption", {}, repos);
  const dessin = s("svg", { viewBox: `0 0 ${LARGEUR} ${HAUTEUR}`, preserveAspectRatio: "none", role: "img", "aria-label": `Profil : altitude de ${bas} à ${haut} mètres` },
    s("path", { d: `M0,${HAUTEUR}L${ligne}L${LARGEUR},${HAUTEUR}Z`, fill: teinte, opacity: 0.2 }),
    s("path", { d: `M${ligne}`, fill: "none", stroke: teinte, "stroke-width": 2, "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" }),
    repere);
  const bouger = (e) => {
    const r = dessin.getBoundingClientRect();
    const vise = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * total;
    const p = points.find((q) => q.m >= vise) ?? points.at(-1);
    repere.setAttribute("x1", x(p));
    repere.setAttribute("x2", x(p));
    repere.setAttribute("visibility", "visible");
    legende.textContent = `km ${nombre.format(p.m / 1000)} : ${p.ele} m`;
    survol?.(p);
  };
  const quitter = () => {
    repere.setAttribute("visibility", "hidden");
    legende.textContent = repos;
    survol?.(null);
  };
  dessin.addEventListener("pointermove", bouger);
  dessin.addEventListener("pointerdown", bouger);
  dessin.addEventListener("pointerleave", quitter);
  dessin.addEventListener("pointercancel", quitter);
  return h("figure", { class: "profil" }, dessin, legende);
}

const OSM = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

/** Carte vide avec ses fonds au choix ; « fond » est celui affiché d'abord, « carte.fonds » les donne par nom. */
export function creerFond(conteneur, fond = "OpenStreetMap") {
  const carte = L.map(conteneur, { zoomSnap: 0.5 }).setView([46.6, 2.4], 5);
  carte.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  const plan = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: OSM });
  const relief = L.tileLayer("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", {
    maxZoom: 17,
    attribution: `${OSM}, SRTM | © <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)`,
  });
  const ign = (couche, format) => L.tileLayer(
    "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&STYLE=normal&TILEMATRIXSET=PM" +
      `&LAYER=${couche}&FORMAT=image/${format}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`,
    { maxZoom: 19, attribution: '© <a href="https://www.ign.fr">IGN</a>' },
  );
  const fonds = carte.fonds = {
    OpenStreetMap: plan,
    "Relief (OpenTopoMap)": relief,
    "Plan IGN": ign("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "png"),
    "Photo aérienne IGN": ign("ORTHOIMAGERY.ORTHOPHOTOS", "jpeg"),
  };
  fonds[fond].addTo(carte);
  L.control.layers(fonds).addTo(carte);
  L.control.scale({ imperial: false }).addTo(carte);
  return carte;
}

export function creerCarte(conteneur, choisir) {
  const carte = creerFond(conteneur);

  const groupe = L.featureGroup().addTo(carte);
  const curseur = L.circleMarker([0, 0], { radius: 7, color: "#fff", weight: 3, fillColor: "#16241f", fillOpacity: 1, interactive: false });
  let traces = new Map();

  return {
    carte,
    /** circuits : [{ id, points, teinte, nom, repere }] ; « departs » marque le départ de chacun, et pas du seul premier. */
    dessiner(circuits, departs = false) {
      groupe.clearLayers();
      traces = new Map();
      for (const c of circuits) {
        const ligne = c.points.map((p) => [p.lat, p.lon]);
        const bord = L.polyline(ligne, { color: "#fff", weight: 8, opacity: 0.9 });
        const trait = L.polyline(ligne, { color: c.teinte, weight: 4 });
        // Le repère est posé à un endroit propre à chaque circuit : les départs se superposent souvent.
        const i = Math.floor(c.points.length * (0.3 + 0.13 * (traces.size % 4)));
        const plaque = L.marker(ligne[i], {
          icon: L.divIcon({ className: "plaque-carte", html: h("span", { style: `background:${c.teinte}` }, c.repere), iconSize: [26, 26] }),
          title: c.nom, alt: c.nom,
        });
        const g = L.featureGroup([bord, trait, plaque]).on("click", () => choisir(c.id)).addTo(groupe);
        traces.set(c.id, { g, bord, trait, plaque });
      }
      for (const c of departs ? circuits : circuits.slice(0, 1)) {
        L.circleMarker([c.points[0].lat, c.points[0].lon], { radius: 6, color: "#16241f", weight: 3, fillColor: "#fff", fillOpacity: 1 })
          .bindTooltip(departs ? `Départ : ${c.nom}` : "Départ du circuit A").addTo(groupe);
      }
    },
    /** Met un circuit en avant ; null les montre tous à égalité. */
    surligner(id, cadrer = true) {
      for (const [k, t] of traces) {
        const pale = id !== null && k !== id;
        t.trait.setStyle({ opacity: pale ? 0.35 : 1, weight: k === id ? 5 : 4 });
        t.bord.setStyle({ opacity: pale ? 0.3 : 0.9 });
        t.plaque.setOpacity(pale ? 0.55 : 1);
        if (k === id) t.g.bringToFront();
      }
      const cible = traces.get(id)?.g ?? groupe;
      if (cadrer && traces.size) carte.fitBounds(cible.getBounds(), { padding: [28, 28], maxZoom: 16 });
    },
    pointer(p) {
      if (p) curseur.setLatLng([p.lat, p.lon]).addTo(carte);
      else curseur.remove();
    },
  };
}
