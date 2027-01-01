// Fenêtre d'aperçu : profil par sections, pentes moyennes et revêtements.
import { config } from "../config.js";
import { creerFond, km, L } from "./circuits.js";
import { dialogue, h, s } from "./dom.js";
import { classePente, CLASSES_PENTE, LONGUEURS, pointA, portion, sections } from "./pentes.js";
import { bilan, chargerRevetement, decoderTroncons, dominant, REVETEMENTS } from "./revetement.js";

const nombre = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const pct = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0, signDisplay: "exceptZero" });
const pente1 = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const longueurLisible = (m) => (m < 1000 ? `${m} m` : `${m / 1000} km`);
const pastille = (couleur) => h("span", { class: "pastille", style: `background:${couleur}` });

/** Graduations rondes : au plus « max » intervalles. */
function pasRond(etendue, max) {
  const brut = etendue / max;
  const p = 10 ** Math.floor(Math.log10(brut));
  return [1, 2, 5, 10].map((k) => k * p).find((v) => v >= brut);
}

/** « apresRecherche » reçoit les tronçons quand il a fallu les chercher et que toutes les sources ont répondu. */
export function ouvrirApercu(circuit, apresRecherche) {
  const { points } = circuit;
  const total = points.at(-1).m;
  const avecAltitude = points[0].ele !== null;
  // Au départ, des sections assez larges pour que leur pente s'écrive au-dessus du profil.
  const possibles = LONGUEURS.filter((l) => l <= Math.max(200, total / 2) && total / l <= 400);
  const visees = window.innerWidth < 600 ? 8 : 16;
  let longueur = possibles.find((l) => total / l <= visees) ?? possibles.at(-1);
  let decoupe = avecAltitude ? sections(points, longueur) : [];
  let troncons = circuit.revetement ? decoderTroncons(circuit.revetement, total) : null;
  let mode = avecAltitude ? "pente" : "revetement";
  let position = null; // distance visée sur le profil
  let carte;
  let couche;
  let curseur;

  const zoneCarte = h("div", { class: "carte-apercu", role: "region", "aria-label": "Carte du circuit" });
  const graphique = h("div", { class: "graphique" });
  const lecture = h("p", { class: "lecture", "aria-live": "polite" });
  const legendePente = h("ul", { class: "legende" });
  const blocRevetement = h("div", { class: "bilan" });
  const tableau = h("tbody", {});
  const invite = avecAltitude
    ? "Parcourez le profil pour lire chaque section."
    : "Ce GPX ne contient pas d'altitude : seules les données de revêtement sont disponibles.";

  // --- Carte ---
  function colorer() {
    couche.clearLayers();
    L.polyline(points.map((p) => [p.lat, p.lon]), { color: "#16241f", weight: 7, opacity: 0.75, interactive: false }).addTo(couche);
    const morceaux = mode === "pente"
      ? decoupe.map((d) => ({ pts: d.points, couleur: classePente(d.pente).couleur }))
      : (troncons ?? []).map((t) => ({ pts: portion(points, t.debut, t.fin), couleur: REVETEMENTS[t.type].couleur }));
    for (const { pts, couleur } of morceaux) {
      L.polyline(pts.map((p) => [p.lat, p.lon]), { color: couleur, weight: 4.5, lineCap: "butt", interactive: false }).addTo(couche);
    }
  }

  // --- Profil et ruban de revêtement, à la même échelle horizontale ---
  const G = 44; // marge de l'axe des altitudes
  const HAUT = 190;
  const RUBAN = HAUT + 10;
  let reperes = null;

  function tracer() {
    const largeur = graphique.clientWidth;
    if (!largeur) return;
    const x = (m) => G + (m / total) * (largeur - G - 4);
    const contenu = [];
    if (avecAltitude) {
      const alt = points.map((p) => p.ele);
      const bas = alt.reduce((a, b) => Math.min(a, b));
      const haut = Math.max(alt.reduce((a, b) => Math.max(a, b)), bas + 50);
      const y = (e) => HAUT - 4 - ((e - bas) / (haut - bas)) * (HAUT - 30);
      const pas = pasRond(haut - bas, 4);
      for (let e = Math.ceil(bas / pas) * pas; e <= haut; e += pas) {
        contenu.push(s("line", { x1: G, x2: largeur - 4, y1: y(e), y2: y(e), class: "grille" }),
          s("text", { x: G - 6, y: y(e) + 4, class: "axe", "text-anchor": "end" }, e));
      }
      const ligne = (pts) => pts.map((p) => `${x(p.m).toFixed(1)},${y(p.ele).toFixed(1)}`).join("L");
      for (const d of decoupe) {
        const l = x(d.fin) - x(d.debut);
        const jeu = l > 8 ? 1 : 0;
        contenu.push(s("path", {
          d: `M${x(d.debut).toFixed(1)},${HAUT}L${ligne(d.points)}L${(x(d.fin) - jeu).toFixed(1)},${HAUT}Z`,
          fill: classePente(d.pente).couleur,
        }));
        if (l >= 34) {
          const sommet = Math.min(...d.points.map((p) => y(p.ele)));
          contenu.push(s("text", { x: (x(d.debut) + x(d.fin)) / 2, y: Math.max(11, sommet - 7), class: "valeur", "text-anchor": "middle" }, `${pct.format(d.pente)} %`));
        }
      }
      contenu.push(s("path", { d: `M${ligne(points)}`, class: "crete" }));
    }
    const yr = avecAltitude ? RUBAN : 0;
    if (troncons) {
      for (const t of troncons) {
        const l = x(t.fin) - x(t.debut);
        contenu.push(s("rect", { x: x(t.debut), y: yr, width: Math.max(0.5, l > 5 ? l - 1 : l), height: 16, fill: REVETEMENTS[t.type].couleur }));
      }
    } else {
      contenu.push(s("rect", { x: G, y: yr, width: largeur - G - 4, height: 16, class: "ruban-vide" }));
    }
    const pasKm = pasRond(total / 1000, Math.max(3, Math.floor(largeur / 65)));
    for (let k = 0; k * 1000 <= total; k += pasKm) {
      contenu.push(s("text", { x: x(k * 1000), y: yr + 32, class: "axe", "text-anchor": k ? "middle" : "start" }, `${nombre.format(k)}${k ? "" : " km"}`));
    }
    const cadre = s("rect", { y: 0, height: yr + 16, class: "cadre", visibility: "hidden" });
    const trait = s("line", { y1: 0, y2: yr + 16, class: "repere", visibility: "hidden" });
    reperes = { cadre, trait, x };
    graphique.replaceChildren(s("svg", {
      width: largeur, height: yr + 38, tabindex: 0, role: "slider",
      "aria-label": "Position sur le circuit", "aria-valuemin": 0, "aria-valuemax": Math.round(total), "aria-valuenow": Math.round(position ?? 0),
      onpointermove: viser, onpointerdown: viser,
      onpointerleave: (e) => { if (e.pointerType === "mouse") pointer(null); },
      onkeydown: clavier,
    }, contenu, cadre, trait));
    pointer(position);
  }

  function viser(e) {
    const r = graphique.getBoundingClientRect();
    pointer(Math.max(0, Math.min(1, (e.clientX - r.left - G) / (r.width - G - 4))) * total);
  }
  function clavier(e) {
    const sens = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!sens) return;
    e.preventDefault();
    pointer(position === null ? longueur / 2 : Math.max(0, Math.min(total, position + sens * longueur)));
  }

  function pointer(m) {
    position = m;
    if (!reperes) return;
    const { cadre, trait, x } = reperes;
    const visible = m === null ? "hidden" : "visible";
    trait.setAttribute("visibility", visible);
    cadre.setAttribute("visibility", avecAltitude ? visible : "hidden");
    if (m === null) {
      curseur?.remove();
      lecture.textContent = invite;
      return;
    }
    const p = pointA(points, m);
    trait.setAttribute("x1", x(m));
    trait.setAttribute("x2", x(m));
    if (carte) curseur.setLatLng([p.lat, p.lon]).addTo(carte);
    const ici = troncons?.find((t) => m <= t.fin) ?? null;
    const revetement = ici && `${REVETEMENTS[ici.type].nom}${ici.deduit ? " (estimé)" : ""}`;
    const d = decoupe.find((q) => m <= q.fin) ?? decoupe.at(-1);
    let texte = `Km ${nombre.format(m / 1000)}`;
    if (d) {
      cadre.setAttribute("x", x(d.debut));
      cadre.setAttribute("width", x(d.fin) - x(d.debut));
      texte += `, ${Math.round(p.ele)} m. Section de ${nombre.format(d.debut / 1000)} à ${nombre.format(d.fin / 1000)} km : ${pente1.format(d.pente)} % en moyenne, ${d.plus} m de montée, ${d.moins} m de descente`;
    }
    lecture.textContent = [texte, revetement].filter(Boolean).join(". ") + ".";
    graphique.firstChild.setAttribute("aria-valuenow", Math.round(m));
    graphique.firstChild.setAttribute("aria-valuetext", lecture.textContent);
  }

  // --- Légendes et tableau ---
  function ecrireTableau() {
    tableau.replaceChildren(...decoupe.map((d) => h("tr", {},
      h("th", { scope: "row" }, `${nombre.format(d.debut / 1000)} à ${nombre.format(d.fin / 1000)}`),
      h("td", {}, pastille(classePente(d.pente).couleur), `${pente1.format(d.pente)} %`),
      h("td", {}, `${d.plus} m`), h("td", {}, `${d.moins} m`),
      h("td", {}, troncons ? REVETEMENTS[dominant(troncons, d.debut, d.fin)].nom : "…"))));
  }

  const boutonReessayer = () => h("button", { class: "bouton discret", type: "button", onclick: charger }, "Réessayer");

  function ecrireRevetement(...suite) {
    const b = bilan(troncons);
    blocRevetement.replaceChildren(
      h("ul", { class: "legende" }, b.types.map((t) => h("li", {},
        pastille(REVETEMENTS[t.type].couleur), h("strong", {}, `${Math.round(t.part * 100) || "< 1"} %`), ` ${REVETEMENTS[t.type].nom} (${km(t.metres)})`))),
      b.deduit > 0.005 ? h("p", { class: "note" }, `Pour ${Math.max(1, Math.round(b.deduit * 100))} % du parcours, le revêtement est estimé d'après le type ou l'état de la voie.`) : "",
      ...suite);
  }

  function recevoir(t, ...suite) {
    troncons = t;
    ecrireRevetement(...suite);
    ecrireTableau();
    tracer();
    if (mode === "revetement") colorer();
  }

  async function charger() {
    const attente = (texte) => h("p", { class: "note", role: "status" }, texte);
    blocRevetement.replaceChildren(attente("Recherche des revêtements auprès de l'IGN et d'OpenStreetMap…"));
    try {
      const { troncons: t, manque } = await chargerRevetement(circuit.trace, points, config, (premier) => {
        if (zoneCarte.isConnected) recevoir(premier, attente("Premier résultat. La seconde source peut prendre une minute pour le préciser."));
      });
      if (!manque) apresRecherche?.(t);
      if (!zoneCarte.isConnected) return;
      if (manque) recevoir(t, h("p", { class: "note" }, `${manque} ne répond pas pour le moment : résultat moins précis.`), boutonReessayer());
      else recevoir(t);
    } catch (e) {
      blocRevetement.replaceChildren(h("p", { class: "erreur-champ", role: "alert" }, e.message), boutonReessayer());
    }
  }

  // --- Réglages ---
  const valeur = h("output", {}, longueurLisible(longueur));
  const reglette = h("input", {
    type: "range", min: 0, max: possibles.length - 1, step: 1,
    "aria-valuetext": longueurLisible(longueur),
    oninput: () => {
      longueur = possibles[reglette.value];
      valeur.textContent = longueurLisible(longueur);
      reglette.setAttribute("aria-valuetext", valeur.textContent);
      decoupe = sections(points, longueur);
      tracer();
      ecrireTableau();
      if (mode === "pente") colorer();
    },
  });
  reglette.value = Math.max(0, possibles.indexOf(longueur));
  const choixMode = (v, nom) => h("label", {},
    h("input", { type: "radio", name: "couleur-trace", value: v, checked: v === mode, onchange: () => { mode = v; colorer(); } }), h("span", {}, nom));

  legendePente.append(...CLASSES_PENTE.map((c) => h("li", {}, pastille(c.couleur), c.nom)));
  lecture.textContent = invite;
  ecrireTableau();

  const observateur = new ResizeObserver(tracer);
  dialogue(circuit.nom, (fermer) => h("div", { class: "apercu-circuit" },
    h("button", { class: "fermer", type: "button", "aria-label": "Fermer l'aperçu", onclick: fermer }, "×"),
    avecAltitude && h("div", { class: "reglages" },
      h("label", { class: "reglette" }, h("span", {}, "Longueur des sections : ", valeur), reglette),
      h("fieldset", { class: "bascule" }, h("legend", {}, "Couleurs de la carte"), choixMode("pente", "Pente"), choixMode("revetement", "Revêtement"))),
    h("div", { class: "volets" },
      h("div", {}, graphique, lecture),
      zoneCarte,
      h("div", {},
        h("h3", {}, "Revêtement"), blocRevetement,
        avecAltitude && h("h3", {}, "Pente moyenne"), avecAltitude && legendePente)),
    avecAltitude && h("details", { class: "tableau" },
      h("summary", {}, "Détail de chaque section"),
      h("div", { class: "defile" }, h("table", {},
        h("thead", {}, h("tr", {}, ["Km", "Pente", "Montée", "Descente", "Revêtement principal"].map((t) => h("th", { scope: "col" }, t)))),
        tableau))),
    h("p", { class: "note" }, "Revêtements : © contributeurs OpenStreetMap et © IGN (BD TOPO), rattachés automatiquement à la trace. À vérifier avant de choisir ses chaussures.")),
  {
    classe: "grand",
    ouverture() {
      carte = creerFond(zoneCarte);
      couche = L.featureGroup().addTo(carte);
      curseur = L.circleMarker([0, 0], { radius: 7, color: "#fff", weight: 3, fillColor: "#16241f", fillOpacity: 1, interactive: false });
      colorer();
      carte.fitBounds(couche.getBounds(), { padding: [20, 20], animate: false });
      observateur.observe(graphique);
      if (troncons) ecrireRevetement();
      else charger();
    },
    fermeture() {
      observateur.disconnect();
      carte.remove();
    },
  });
}
