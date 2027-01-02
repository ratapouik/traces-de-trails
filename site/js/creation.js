// Page « Créer un circuit » : dessin sur la carte, aimanté aux chemins existants.
import { config } from "../config.js";
import { chiffres, creerFond, etapes, L, profil } from "./circuits.js";
import { chercherLieux, mesurerAltitudes, RESEAUX, suivre } from "./aimant.js";
import { creerItineraire } from "./itineraire.js";
import { ouvrirApercu } from "./apercu.js";
import { choisirTrace } from "./bibliotheque.js";
import { champPrenom, entreeGpx, lireFichierGpx, pluriel, retenirPrenom, telechargerGpx } from "./commun.js";
import { annoncer, champ, dialogue, executer, h } from "./dom.js";

const BROUILLON = "circuit-en-cours";
const TEINTE = "#d0245a";
const ZOOM_MIN = 11; // en dessous, un appui rapproche la carte au lieu de poser un point
const PIXELS_AIMANT = 40;

const lireBrouillon = () => {
  try { return JSON.parse(localStorage.getItem(BROUILLON)); } catch { return null; }
};
const garderBrouillon = (b) => {
  try {
    if (b) localStorage.setItem(BROUILLON, JSON.stringify(b));
    else localStorage.removeItem(BROUILLON);
  } catch { /* stockage bloqué ou plein : le dessin continue sans brouillon */ }
};

const point = (classe, contenu = "") => L.divIcon({ className: `point-trace ${classe}`, html: h("span", {}, contenu), iconSize: [36, 36] });

/** Milieu d'un tronçon, mesuré le long du tracé. */
function milieu(points) {
  const avance = [0];
  const k = Math.cos((points[0].lat * Math.PI) / 180);
  for (let i = 1; i < points.length; i++) {
    avance.push(avance[i - 1] + Math.hypot(points[i].lat - points[i - 1].lat, k * (points[i].lon - points[i - 1].lon)));
  }
  const i = Math.max(1, avance.findIndex((m) => m >= avance.at(-1) / 2));
  const t = avance[i] === avance[i - 1] ? 0 : (avance.at(-1) / 2 - avance[i - 1]) / (avance[i] - avance[i - 1]);
  return [points[i - 1].lat + t * (points[i].lat - points[i - 1].lat), points[i - 1].lon + t * (points[i].lon - points[i - 1].lon)];
}

/** Bornes kilométriques, espacées pour rester lisibles. */
function bornes(points) {
  const total = points.at(-1).m;
  const pas = [1000, 2000, 5000, 10000].find((p) => total / p <= 25) ?? 20000;
  const liste = [];
  let vise = pas;
  for (const p of points) {
    if (p.m >= vise && total - p.m > pas / 4) { liste.push({ p, km: vise / 1000 }); vise += pas; }
  }
  return liste;
}

export async function pageCreation(stockage) {
  let carte;
  let trace;
  let poignees;
  let curseur;
  let glisse = false; // ne pas redessiner sous le doigt
  let menuFerme = 0;
  let circuit = null;
  let dessine = false;
  let quitte = false;

  const choixMode = (valeur, libelle, actif) => h("label", {}, h("input", { type: "radio", name: "mode", value: valeur, checked: actif }), h("span", {}, libelle));
  const modes = h("fieldset", { class: "bascule" }, h("legend", { class: "invisible" }, "Façon de tracer"),
    choixMode("aimant", "Suivre les chemins", true), choixMode("droit", "Ligne droite", false));
  const reseau = h("select", { "aria-label": "Chemins suivis" }, Object.entries(RESEAUX).map(([cle, r]) => h("option", { value: cle }, `Chemins ${r.nom}`)));
  reseau.hidden = !config.geoapify;
  const droit = () => modes.querySelector(":checked").value === "droit";
  modes.addEventListener("change", () => { reseau.disabled = droit(); });
  const mode = () => (droit() ? "droit" : reseau.value);
  reseau.addEventListener("change", () => {
    // Le plan affiché montre les chemins suivis, sauf si l'usager a choisi un autre fond.
    const plans = Object.values(RESEAUX).map((r) => carte.fonds[r.fond]).filter((f) => carte.hasLayer(f));
    if (!plans.length) return;
    for (const f of plans) f.remove();
    carte.fonds[RESEAUX[reseau.value].fond].addTo(carte);
  });

  const itineraire = creerItineraire({
    suivre: (a, b, m) => suivre(a, b, m, config),
    mesurer: (points) => mesurerAltitudes(points, config),
    changer: () => { if (dessine) afficher(); },
  });

  // --- Outils ---
  const outil = (libelle, action) => h("button", { class: "bouton discret", type: "button", onclick: action }, libelle);
  const annuler = outil("Annuler", () => itineraire.annuler());
  const retablir = outil("Rétablir", () => itineraire.retablir());
  const fermer = outil("Fermer la boucle", () => itineraire.fermer(mode()));
  const allerRetour = outil("Aller-retour", () => itineraire.allerRetour());
  const inverser = outil("Inverser le sens", () => itineraire.inverser());
  const vider = outil("Tout effacer", () => { itineraire.vider(); annoncer("Circuit effacé. « Annuler » le fait revenir."); });
  const etatTrace = h("p", { class: "etat-trace", "aria-live": "polite" });
  const resultat = h("div", {});
  const zoneCarte = h("div", { class: "carte carte-creation", role: "region", "aria-label": "Carte de dessin" });

  const actionsFin = h("div", { class: "actions" },
    h("button", { class: "bouton", type: "button", onclick: enregistrer }, "Enregistrer dans la bibliothèque"),
    outil("Télécharger le GPX", () => telechargerGpx({ ...circuit, nom: "Circuit dessiné" })),
    outil("Pentes et revêtement", () => ouvrirApercu({ ...circuit, nom: "Circuit dessiné", points: etapes(circuit.trace) })));

  // --- Recherche d'un lieu ---
  const lieu = h("input", { type: "search", placeholder: "Sommet, village, parking…", "aria-label": "Chercher un lieu", enterkeyhint: "search" });
  const trouves = h("ul", { class: "choix" });
  const chercher = h("button", { class: "bouton", type: "submit" }, "Chercher");
  const recherche = h("form", {
    class: "recherche-lieu", role: "search",
    onsubmit: (e) => {
      e.preventDefault();
      if (!lieu.value.trim()) return trouves.replaceChildren();
      executer(chercher, async () => {
        const liste = await chercherLieux(lieu.value.trim(), config);
        trouves.replaceChildren(...(liste.length
          ? liste.map((l) => h("li", {}, h("button", { type: "button", onclick: () => { trouves.replaceChildren(); carte.setView([l.lat, l.lon], 15); } }, h("strong", {}, l.nom), h("span", {}, l.detail))))
          : [h("li", { class: "vide" }, "Aucun lieu trouvé en France avec ce nom.")]));
      });
    },
  }, lieu, chercher, outil("Ma position", (e) => {
    const bouton = e.currentTarget;
    executer(bouton, () => new Promise((ok, non) => {
      if (!navigator.geolocation) return non(new Error("Ce navigateur ne donne pas la position."));
      navigator.geolocation.getCurrentPosition(
        (p) => { if (!quitte) carte.setView([p.coords.latitude, p.coords.longitude], 15); ok(); },
        () => non(new Error("Position indisponible. Autorisez la localisation, ou cherchez un lieu.")),
        { enableHighAccuracy: true, timeout: 10000 });
    }));
  }));

  // --- Partir d'une trace ---
  function importer(t) {
    itineraire.importer(t.trace);
    cadrer();
    annoncer(`« ${t.nom} » est prête à retoucher.`);
  }
  const fichier = entreeGpx({
    onchange: async () => {
      const f = fichier.files[0];
      fichier.value = "";
      if (!f) return;
      try {
        const lu = await lireFichierGpx(f);
        if (!quitte) importer(lu);
      } catch (e) { annoncer(e.message, true); }
    },
  });
  const depart = h("details", { class: "depuis-trace" },
    h("summary", {}, "Partir d'une trace existante"),
    h("p", {}, "Elle remplace le dessin en cours. Déplacez ses points pour la retoucher, ou continuez-la."),
    h("p", {}, outil("Choisir dans la bibliothèque", (e) => executer(e.currentTarget, () => choisirTrace(stockage, importer)))),
    champ("Ou un fichier GPX", fichier));

  // --- Affichage ---
  const tolerance = () => {
    const c = carte.getSize().divideBy(2);
    return Math.max(60, carte.distance(carte.containerPointToLatLng(c), carte.containerPointToLatLng(c.add([PIXELS_AIMANT, 0]))));
  };
  const vise = (latlng) => ({ lat: latlng.lat, lon: latlng.wrap().lng, tolerance: tolerance() });
  const cadrer = () => { if (trace.getLayers().length) carte.fitBounds(trace.getBounds(), { padding: [30, 30], maxZoom: 16 }); };

  function menuPoint(i, total) {
    const agir = (libelle, action, classe = "") => h("button", { class: `bouton discret ${classe}`, type: "button", onclick: () => { carte.closePopup(); action(); } }, libelle);
    const premier = i === 0;
    return h("div", { class: "menu-point" },
      h("strong", {}, premier ? "Départ" : i === total - 1 ? "Arrivée" : `Point ${i + 1}`),
      total > 1 && i < total - 1 && !(premier && itineraire.estBoucle) &&
        agir(premier && total > 2 ? "Fermer la boucle ici" : "Repasser par ici", () => itineraire.repasser(i, mode())),
      agir("Supprimer ce point", () => itineraire.supprimer(i, mode()), "danger-texte"));
  }

  const glissable = (marque, poser) => marque
    .on("dragstart", () => { glisse = true; carte.closePopup(); })
    .on("dragend", () => { glisse = false; poser(vise(marque.getLatLng())); });

  function dessiner(troncons) {
    if (glisse) return;
    trace.clearLayers();
    poignees.clearLayers();
    for (const t of troncons) {
      const ligne = t.points.map((p) => [p.lat, p.lon]);
      L.polyline(ligne, { color: "#fff", weight: 8, opacity: 0.9, interactive: false }).addTo(trace);
    }
    for (const t of troncons) {
      const ligne = t.points.map((p) => [p.lat, p.lon]);
      const attente = t.statut === "attente";
      L.polyline(ligne, { color: TEINTE, weight: 4, opacity: attente ? 0.4 : 1, dashArray: t.statut === "ok" ? null : "6 8", interactive: false }).addTo(trace);
    }
    if (circuit) {
      for (const { p, km } of bornes(etapes(circuit.trace))) {
        L.marker([p.lat, p.lon], { icon: L.divIcon({ className: "borne", html: h("span", {}, km), iconSize: [22, 16] }), interactive: false, keyboard: false }).addTo(poignees);
      }
    }
    troncons.forEach((t, i) => {
      if (t.statut === "attente") return;
      const ou = milieu(t.points);
      const marque = L.marker(ou, { icon: point("milieu"), draggable: true, keyboard: false, title: "Glisser pour dévier le tracé" }).addTo(poignees);
      const inserer = (p) => itineraire.inserer(i, p, mode());
      glissable(marque, inserer).on("click", () => inserer(vise(marque.getLatLng())));
    });
    const { points } = itineraire;
    points.forEach((p, i) => {
      if (i === points.length - 1 && itineraire.estBoucle) return; // déjà marqué par le départ
      const classe = i === 0 ? "depart" : i === points.length - 1 ? "arrivee" : "";
      const nom = i === 0 ? "Départ" : i === points.length - 1 ? "Arrivée" : `Point ${i + 1}`;
      const marque = L.marker([p.lat, p.lon], { icon: point(classe), draggable: true, title: nom, alt: nom, zIndexOffset: i === 0 ? 2000 : 1000 }).addTo(poignees);
      glissable(marque, (q) => itineraire.deplacer(i, q, mode())).bindPopup(() => menuPoint(i, points.length));
    });
  }

  function direEtat(troncons) {
    const nombre = (s) => troncons.filter((t) => t.statut === s).length;
    const [loin, panne] = [nombre("loin"), nombre("panne")];
    const lignes = [];
    if (!itineraire.points.length) lignes.push("La distance et le profil s'afficheront ici.");
    else if (!troncons.length) lignes.push("Départ posé. Touchez la carte plus loin sur le parcours voulu.");
    else if (itineraire.occupe) lignes.push("Calcul du tracé…");
    if (loin) {
      lignes.push(`${pluriel(loin, "tronçon")} en pointillés : aucun chemin connu ici, le tracé va tout droit. Rapprochez le point d'un chemin${config.geoapify ? `, ou essayez les chemins ${reseau.value === "osm" ? "IGN" : "OpenStreetMap"}` : " du Plan IGN"}.`);
    }
    const contenu = lignes.map((l) => h("span", {}, l));
    if (panne || itineraire.altitudesEnPanne) {
      contenu.push(h("span", { class: "erreur-champ" }, panne ? "Le service de chemins n'a pas répondu : une partie du tracé va tout droit. " : "Les altitudes n'ont pas pu être lues. "),
        outil("Réessayer", () => itineraire.reessayer()));
    }
    etatTrace.replaceChildren(...contenu);
    return panne > 0;
  }

  function afficher() {
    if (quitte) return;
    const troncons = itineraire.troncons();
    circuit = itineraire.circuit();
    const incomplet = direEtat(troncons) || itineraire.occupe;
    const n = itineraire.points.length;
    annuler.disabled = !itineraire.peutAnnuler;
    retablir.disabled = !itineraire.peutRetablir;
    fermer.disabled = n < 2 || itineraire.estBoucle;
    allerRetour.disabled = n < 2;
    inverser.disabled = n < 2;
    vider.disabled = !n;
    for (const b of actionsFin.children) b.disabled = !circuit || incomplet;
    dessiner(troncons);
    curseur.remove();
    if (circuit) {
      resultat.replaceChildren(chiffres(circuit), itineraire.occupe && circuit.dplus === null
        ? h("p", { class: "sans-profil" }, "Lecture du relief…")
        : profil(etapes(circuit.trace), TEINTE, (p) => { if (p) curseur.setLatLng([p.lat, p.lon]).addTo(carte); else curseur.remove(); }));
    } else resultat.replaceChildren();
    if (!itineraire.occupe) garderBrouillon(n ? itineraire.exporter() : null);
  }

  function enregistrer() {
    const fini = circuit;
    dialogue("Enregistrer le circuit", (fermerFenetre) => {
      const nom = h("input", { type: "text", required: true, maxlength: 80, placeholder: "Boucle des crêtes" });
      const secteur = h("input", { type: "text", maxlength: 80, placeholder: "Chartreuse" });
      const auteur = champPrenom();
      const commentaire = h("textarea", { maxlength: 500, rows: 3 });
      const envoyer = h("button", { class: "bouton", type: "submit" }, "Enregistrer");
      return h("form", {
        onsubmit: (e) => {
          e.preventDefault();
          executer(envoyer, async () => {
            if (!nom.value.trim() || !auteur.value.trim()) throw new Error("Indiquez un nom de circuit et votre prénom.");
            if ((await stockage.listerTraces()).some((t) => t.trace === fini.trace)) throw new Error("Ce tracé est déjà dans la bibliothèque.");
            await stockage.ajouterTraces([{ ...fini, nom: nom.value.trim(), lieu: secteur.value.trim(), auteur: auteur.value.trim(), commentaire: commentaire.value.trim() }]);
            retenirPrenom(auteur.value.trim());
            garderBrouillon(null);
            fermerFenetre();
            location.hash = "#/bibliotheque";
            annoncer("Circuit enregistré. Vous pouvez maintenant le proposer pour une sortie.");
          });
        },
      },
        h("p", {}, "Le circuit sera visible par tous dans la bibliothèque."),
        chiffres(fini),
        champ("Nom du circuit", nom), champ("Secteur (facultatif)", secteur),
        champ("Votre prénom ou pseudo", auteur), champ("Commentaire (facultatif)", commentaire), envoyer);
    });
  }

  const page = h("div", {},
    h("h1", {}, "Créer un circuit"),
    h("p", { class: "chapeau" }, "Touchez la carte pour poser le départ, puis les points suivants : le tracé suit les chemins entre eux."),
    h("div", { class: "creation" },
      h("div", { class: "creation-carte" },
        recherche, trouves,
        h("div", { class: "reglages-trace" }, modes, reseau),
        zoneCarte,
        h("div", { class: "actions" }, annuler, retablir, fermer, allerRetour, inverser, vider)),
      h("div", { class: "creation-bilan" },
        etatTrace, resultat, actionsFin,
        h("details", { class: "depuis-trace" },
          h("summary", {}, "Comment corriger le tracé"),
          h("ul", {},
            h("li", {}, "Glissez un petit rond blanc pour dévier le tracé par un autre chemin."),
            h("li", {}, "Glissez un point pour le déplacer."),
            h("li", {}, "Touchez un point pour le supprimer ou y repasser."),
            h("li", {}, "Passez en « Ligne droite » pour couper là où aucun chemin n'est connu."))),
        depart,
        h("p", { class: "note" }, `Le tracé suit les routes, chemins et sentiers de l'IGN, en France${config.geoapify ? ", ou ceux d'OpenStreetMap, partout" : ""}. Un chemin dessiné sur la carte peut être privé, fermé ou effacé : vérifiez avant de partir.`))));

  page.apresAjout = () => {
    carte = creerFond(zoneCarte, RESEAUX[reseau.value].fond);
    if (config.geoapify) carte.attributionControl.addAttribution('<a href="https://www.geoapify.com/">Powered by Geoapify</a>');
    carte.doubleClickZoom.disable();
    trace = L.featureGroup().addTo(carte);
    poignees = L.layerGroup().addTo(carte);
    curseur = L.circleMarker([0, 0], { radius: 7, color: "#fff", weight: 3, fillColor: "#16241f", fillOpacity: 1, interactive: false });
    carte.on("popupclose", () => { menuFerme = Date.now(); });
    carte.on("click", (e) => {
      if (Date.now() - menuFerme < 300) return; // cet appui fermait le menu d'un point
      if (carte.getZoom() < ZOOM_MIN) {
        carte.setView(e.latlng, Math.min(carte.getZoom() + 4, 14));
        return annoncer("Rapprochez-vous encore pour viser un chemin, puis touchez la carte.");
      }
      itineraire.ajouter(vise(e.latlng), mode());
    });
    dessine = true;
    const brouillon = lireBrouillon();
    if (brouillon) {
      try {
        itineraire.restaurer(brouillon);
        cadrer();
        if (itineraire.points.length === 1) carte.setView([itineraire.points[0].lat, itineraire.points[0].lon], 14);
      } catch { garderBrouillon(null); }
    }
    afficher();
    return () => { quitte = true; carte.remove(); };
  };
  return page;
}
