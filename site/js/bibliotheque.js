// Bibliothèque : des traces conservées hors du calendrier, à reprendre pour une sortie.
import { aujourdhui, deIso, jourLong } from "./dates.js";
import { chiffres, couleur, creerCarte, etapes, km, lettre, profil } from "./circuits.js";
import { ouvrirApercu } from "./apercu.js";
import { coderTroncons } from "./revetement.js";
import { AIDE_GPX, champPrenom, entreeGpx, lireFichierGpx, pluriel, retenirPrenom, seulTrace, telechargerGpx, voteOuvert } from "./commun.js";
import { boutonCommentaires } from "./commentaires.js";
import { filtrer, TRANCHES, TRIS } from "./filtres.js";
import { annoncer, champ, confirmer, dialogue, executer, h } from "./dom.js";

const liste = (options) => h("select", {}, options.map(([cle, libelle]) => h("option", { value: cle }, libelle)));
const resume = (t) => [t.lieu, km(t.distance), t.dplus !== null && `${t.dplus} m D+`].filter(Boolean).join(" · ");

/** Recherche, distance et tri ; « changer » reçoit les traces à montrer. */
function barreFiltres(lire, changer) {
  const texte = h("input", { type: "search", placeholder: "Nom, secteur, auteur…" });
  const tranche = liste(TRANCHES);
  const tri = liste(TRIS);
  const appliquer = () => changer(filtrer(lire(), { texte: texte.value, tranche: tranche.value, tri: tri.value }));
  texte.addEventListener("input", appliquer);
  tranche.addEventListener("change", appliquer);
  tri.addEventListener("change", appliquer);
  const bloc = h("div", { class: "filtres", role: "search" }, champ("Rechercher", texte), champ("Distance", tranche), champ("Trier par", tri));
  return { bloc, appliquer, vider: () => { texte.value = ""; tranche.value = ""; } };
}

/** Fenêtre de choix d'une trace. « choisir » reçoit la trace retenue. */
export async function choisirTrace(stockage, choisir) {
  const traces = await stockage.listerTraces();
  dialogue("Choisir dans la bibliothèque", (fermer) => {
    if (!traces.length) return h("p", {}, "La bibliothèque est vide. Ajoutez d'abord une trace depuis la page Bibliothèque.");
    const choix = h("ul", { class: "choix" });
    const filtres = barreFiltres(() => traces, (vues) => choix.replaceChildren(...(vues.length
      ? vues.map((t) => h("li", {}, h("button", { type: "button", onclick: () => { fermer(); choisir(t); } }, h("strong", {}, t.nom), h("span", {}, resume(t)))))
      : [h("li", { class: "vide" }, "Aucune trace ne correspond.")])));
    filtres.appliquer();
    return h("div", {}, filtres.bloc, choix);
  });
}

/** Range une copie d'un circuit dans la bibliothèque, sauf si le même tracé y est déjà. */
export async function rangerCircuit(stockage, c, lieu) {
  if ((await stockage.listerTraces()).some((t) => t.trace === c.trace)) throw new Error("Ce tracé est déjà dans la bibliothèque.");
  await stockage.ajouterTraces([{ ...seulTrace(c), auteur: c.auteur, commentaire: c.commentaire, lieu }]);
}

async function proposerPourSortie(stockage, t) {
  const jour = aujourdhui();
  const sorties = (await stockage.listerSorties())
    .filter((s) => s.date >= jour && (voteOuvert(s) || stockage.organisateur))
    .sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));
  dialogue("Proposer pour une sortie", (fermer) => {
    if (!sorties.length) return h("p", {}, "Aucune sortie n'est ouverte aux propositions pour le moment.");
    const sortie = liste(sorties.map((s) => [s.id, `${jourLong(deIso(s.date))} : ${s.titre}`]));
    const auteur = champPrenom();
    const envoyer = h("button", { class: "bouton", type: "submit" }, "Proposer ce circuit");
    return h("form", {
      onsubmit: (e) => {
        e.preventDefault();
        executer(envoyer, async () => {
          const prenom = auteur.value.trim();
          if (!prenom) throw new Error("Indiquez votre prénom.");
          const { circuits } = (await stockage.lireSortie(sortie.value)) ?? {};
          if (!circuits) throw new Error("Cette sortie vient d'être supprimée.");
          if (circuits.some((c) => c.trace === t.trace)) throw new Error("Ce circuit est déjà proposé pour cette sortie.");
          await stockage.proposer(sortie.value, { ...seulTrace(t), auteur: prenom, commentaire: t.commentaire }, stockage.organisateur ? "organisateur" : "usager");
          retenirPrenom(prenom);
          fermer();
          location.hash = `#/sortie/${sortie.value}`;
          annoncer(`« ${t.nom} » est proposé pour cette sortie.`);
        });
      },
    },
      h("p", {}, `« ${t.nom} » s'ajoutera aux circuits soumis au vote.`),
      champ("Sortie", sortie), champ("Votre prénom ou pseudo", auteur), envoyer);
  });
}

/** Ajout d'une ou plusieurs traces. « connues » renvoie les traces déjà rangées. */
function formulaireAjout(stockage, connues, apres) {
  let lues = []; // [{ trace, nom (champ) }]
  const apercu = h("div", { class: "apercu" });
  const lieu = h("input", { type: "text", maxlength: 80, placeholder: "Chartreuse, Belledonne…" });
  const auteur = champPrenom();
  const commentaire = h("textarea", { maxlength: 500, rows: 3 });
  const envoyer = h("button", { class: "bouton", type: "submit", disabled: true }, "Ajouter à la bibliothèque");
  const fichiers = entreeGpx({
    required: true,
    multiple: true,
    onchange: async () => {
      const lot = [...fichiers.files];
      lues = [];
      envoyer.disabled = true;
      apercu.replaceChildren();
      const resultats = await Promise.allSettled(lot.map(lireFichierGpx));
      if (lot.length !== fichiers.files.length || lot.some((f, i) => f !== fichiers.files[i])) return;
      const vues = new Set(connues().map((t) => t.trace));
      resultats.forEach(({ value: c, reason }, i) => {
        const probleme = reason?.message ?? (vues.has(c.trace) ? `« ${lot[i].name} » : ce tracé est déjà dans la bibliothèque.` : null);
        if (probleme) return apercu.append(h("p", { class: "erreur-champ", role: "alert" }, probleme));
        vues.add(c.trace);
        const nom = h("input", { type: "text", required: true, maxlength: 80, value: c.nom });
        lues.push({ c, nom });
        apercu.append(h("div", { class: "lue" }, champ("Nom du circuit", nom), profil(etapes(c.trace), "#173f35"), chiffres(c)));
      });
      envoyer.disabled = !lues.length;
      envoyer.textContent = lues.length > 1 ? `Ajouter ${lues.length} traces` : "Ajouter à la bibliothèque";
    },
  });
  return h("form", {
    onsubmit: (e) => {
      e.preventDefault();
      executer(envoyer, async () => {
        const prenom = auteur.value.trim();
        if (!prenom || lues.some((l) => !l.nom.value.trim())) throw new Error("Indiquez votre prénom et un nom pour chaque circuit.");
        await stockage.ajouterTraces(lues.map(({ c, nom }) => ({
          ...c, nom: nom.value.trim(), lieu: lieu.value.trim(), auteur: prenom, commentaire: commentaire.value.trim(),
        })));
        retenirPrenom(prenom);
        await apres(lues.length);
      });
    },
  },
    champ("Fichiers GPX", fichiers, `Vous pouvez en choisir plusieurs à la fois. ${AIDE_GPX}`),
    apercu,
    champ("Secteur (facultatif)", lieu),
    champ("Votre prénom ou pseudo", auteur),
    champ("Commentaire (facultatif)", commentaire),
    envoyer);
}

export async function pageBibliotheque(stockage, estActuelle) {
  const preparer = (ts) => ts.map((t) => ({ ...t, points: etapes(t.trace) }));
  let traces = preparer(await stockage.listerTraces());
  let choisie = null;
  let carte;
  const vues = new Map();
  const compte = h("h2", { "aria-live": "polite" });
  const cartes = h("div", { class: "circuits" });
  const zoneCarte = h("div", { class: "carte", role: "region", "aria-label": "Carte des traces" });

  function choisir(id, { defiler = false } = {}) {
    choisie = id === choisie ? null : id;
    carte.surligner(choisie);
    for (const [k, v] of vues) v.classList.toggle("actif", k === choisie);
    if (defiler && choisie) vues.get(choisie).scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function actualiser() {
    const fraiches = preparer(await stockage.listerTraces());
    if (!estActuelle()) return;
    traces = fraiches;
    filtres.appliquer();
  }

  function carteTrace(t, i) {
    const garder = async (troncons) => {
      if (t.revetement || (t.uid !== stockage.uid && !stockage.organisateur)) return;
      t.revetement = coderTroncons(troncons);
      await stockage.garderRevetementTrace(t.id, t.revetement).catch(console.warn);
    };
    const supprimer = () => confirmer("Supprimer cette trace ?", `« ${t.nom} » quittera la bibliothèque. Les sorties qui l'utilisent la gardent.`, "Supprimer la trace", async () => {
      await stockage.supprimerTrace(t.id);
      await actualiser();
      annoncer("Trace supprimée.");
    });
    const bouton = (libelle, onclick, classe = "discret") => h("button", { class: `bouton ${classe}`, type: "button", onclick }, libelle);
    return h("article", { class: "circuit", style: `--teinte:${couleur(i)}` },
      h("header", {},
        h("span", { class: "plaque", "aria-hidden": "true" }, lettre(i)),
        h("div", {},
          h("h3", {}, t.nom),
          h("p", { class: "auteur" }, [t.lieu, `ajouté par ${t.auteur}`].filter(Boolean).join(" · ")))),
      profil(t.points, couleur(i), (p) => carte.pointer(p)),
      chiffres(t),
      t.commentaire && h("p", { class: "commentaire" }, t.commentaire),
      h("div", { class: "actions" },
        bouton("Proposer pour une sortie", (e) => executer(e.currentTarget, () => proposerPourSortie(stockage, t)), ""),
        bouton("Pentes et revêtement", () => ouvrirApercu(t, garder)),
        boutonCommentaires(stockage, t),
        bouton("Voir sur la carte", () => { choisir(t.id); if (choisie) zoneCarte.scrollIntoView({ behavior: "smooth", block: "nearest" }); }),
        bouton("Télécharger le GPX", () => telechargerGpx(t)),
        (stockage.organisateur || t.uid === stockage.uid) && bouton("Supprimer", supprimer, "discret danger-texte")));
  }

  const filtres = barreFiltres(() => traces, (visibles) => {
    vues.clear();
    visibles.forEach((t, i) => vues.set(t.id, carteTrace(t, i)));
    compte.textContent = !traces.length ? "La bibliothèque est vide" : visibles.length ? pluriel(visibles.length, "trace") : "Aucune trace ne correspond";
    cartes.replaceChildren(...vues.values());
    filtres.bloc.hidden = !traces.length;
    zoneCarte.hidden = !visibles.length;
    choisie = null;
    if (!visibles.length) return;
    carte.carte.invalidateSize();
    carte.dessiner(visibles.map((t, i) => ({ id: t.id, points: t.points, nom: t.nom, teinte: couleur(i), repere: lettre(i) })), true);
    carte.surligner(null);
  });

  const ajouter = () => dialogue("Ajouter des traces", (fermer) => formulaireAjout(stockage, () => traces, async (n) => {
    fermer();
    filtres.vider();
    await actualiser();
    annoncer(n > 1 ? `${n} traces sont ajoutées à la bibliothèque.` : "La trace est ajoutée à la bibliothèque.");
  }));

  const page = h("div", {},
    h("div", { class: "tete-bibliotheque" },
      h("h1", {}, "Bibliothèque de traces"),
      h("button", { class: "bouton", type: "button", onclick: ajouter }, "Ajouter des traces")),
    h("p", { class: "chapeau" }, "Des circuits à garder sous la main. Parcourez-les, téléchargez-les, ou proposez-en un pour une prochaine sortie."),
    filtres.bloc,
    h("div", { class: "vue-sortie" }, h("div", { class: "colonne" }, compte, cartes), zoneCarte));
  page.apresAjout = () => {
    carte = creerCarte(zoneCarte, (id) => choisir(id, { defiler: true }));
    filtres.appliquer();
    return () => carte.carte.remove();
  };
  return page;
}
