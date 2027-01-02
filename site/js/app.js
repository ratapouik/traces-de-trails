import { config } from "../config.js";
import { aujourdhui, casesDuMois, clotureParDefaut, deIso, jourLong, jourSemaine, moisAnnee, moisCourt, momentCourt, versChampMoment } from "./dates.js";
import { chiffres, couleur, creerCarte, etapes, lettre, profil } from "./circuits.js";
import { ouvrirApercu } from "./apercu.js";
import { chargerRevetement, coderTroncons } from "./revetement.js";
import { AIDE_GPX, champPrenom, entreeGpx, lireFichierGpx, pluriel, retenirPrenom, seulTrace, telechargerGpx, voteOuvert } from "./commun.js";
import { choisirTrace, pageBibliotheque, rangerCircuit } from "./bibliotheque.js";
import { pageCreation } from "./creation.js";
import { boutonCommentaires } from "./commentaires.js";
import { annoncer, champ, confirmer, dialogue, executer, h } from "./dom.js";

const contenu = document.getElementById("contenu");
let stockage;
const recherches = new Set(); // circuits dont le revêtement a déjà été demandé
let nettoyer = null; // libère la carte de la page quittée

// ---------- Calendrier ----------

let moisAffiche = null;

function etatSortie(s) {
  if (s.retenu) return h("span", { class: "etat choisi" }, "Circuit choisi");
  if (voteOuvert(s)) return h("span", { class: "etat ouvert" }, "Vote ouvert");
  return h("span", { class: "etat" }, "Vote clos");
}

function plaqueDate(iso) {
  const d = deIso(iso);
  return h("span", { class: "plaque-date", "aria-hidden": "true" },
    h("span", {}, jourSemaine(d)), h("strong", {}, d.getDate()), h("span", {}, moisCourt(d)));
}

function ligneSortie(s, compter) {
  const details = h("span", { class: "details" }, s.lieu);
  if (compter) {
    stockage.compter(s.id).then((n) => {
      details.textContent = [s.lieu, pluriel(n.circuits, "circuit"), pluriel(n.votes, "vote")].filter(Boolean).join(" · ");
    }).catch(() => {});
  }
  return h("li", {},
    h("a", { class: "sortie", href: `#/sortie/${s.id}` },
      plaqueDate(s.date),
      h("span", { class: "corps" },
        h("span", { class: "invisible" }, `${jourLong(deIso(s.date))} : `),
        h("strong", {}, s.titre), details),
      etatSortie(s)));
}

function calendrier(sorties) {
  const parJour = Map.groupBy ? Map.groupBy(sorties, (s) => s.date) : sorties.reduce((m, s) => m.set(s.date, [...(m.get(s.date) ?? []), s]), new Map());
  const bloc = h("section", { class: "calendrier", "aria-label": "Calendrier" });
  const dessiner = () => {
    const { annee, mois } = moisAffiche;
    const changer = (n) => () => {
      const d = new Date(annee, mois + n, 1);
      moisAffiche = { annee: d.getFullYear(), mois: d.getMonth() };
      dessiner();
      bloc.querySelector(n < 0 ? ".avant" : ".apres").focus();
    };
    const cellule = (iso) => {
      if (!iso) return h("td", {});
      const jour = Number(iso.slice(8));
      const ici = parJour.get(iso);
      const classe = iso === aujourdhui() ? "jour-present" : null;
      if (!ici) return h("td", { class: classe }, h("span", { class: "jour" }, jour));
      const cible = ici.length > 1 ? `#/jour/${iso}` : `#/sortie/${ici[0].id}`;
      const titre = ici.map((s) => s.titre).join(", ");
      return h("td", { class: classe },
        h("a", { class: "jour occupe", href: cible, title: titre, "aria-label": `${jourLong(deIso(iso))} : ${titre}` }, jour));
    };
    const cases = casesDuMois(annee, mois);
    const semaines = [];
    for (let i = 0; i < cases.length; i += 7) semaines.push(h("tr", {}, cases.slice(i, i + 7).map(cellule)));
    bloc.replaceChildren(
      h("div", { class: "mois" },
        h("button", { class: "fleche avant", type: "button", "aria-label": "Mois précédent", onclick: changer(-1) }, "‹"),
        h("h2", { "aria-live": "polite" }, moisAnnee(new Date(annee, mois, 1))),
        h("button", { class: "fleche apres", type: "button", "aria-label": "Mois suivant", onclick: changer(1) }, "›")),
      h("table", {},
        h("thead", {}, h("tr", {}, ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"].map((j) =>
          h("th", { scope: "col", abbr: j }, j.slice(0, 3))))),
        h("tbody", {}, semaines)));
  };
  dessiner();
  return bloc;
}

async function pageAccueil() {
  const sorties = (await stockage.listerSorties()).sort((a, b) => (a.date + a.heure).localeCompare(b.date + b.heure));
  const jour = aujourdhui();
  const aVenir = sorties.filter((s) => s.date >= jour);
  const passees = sorties.filter((s) => s.date < jour).reverse();
  if (!moisAffiche) {
    const d = deIso(aVenir[0]?.date ?? jour);
    moisAffiche = { annee: d.getFullYear(), mois: d.getMonth() };
  }
  return h("div", {},
    h("h1", {}, "Les prochaines sorties"),
    h("p", { class: "chapeau" }, "Ouvrez une sortie pour comparer les circuits, voter, ou proposer votre propre trace GPX."),
    h("div", { class: "accueil" },
      calendrier(sorties),
      h("section", { "aria-label": "Sorties à venir" },
        aVenir.length
          ? h("ul", { class: "sorties" }, aVenir.map((s) => ligneSortie(s, true)))
          : h("p", { class: "vide" }, "Aucune sortie n'est prévue pour le moment. Revenez bientôt."),
        passees.length > 0 && h("details", { class: "passees" },
          h("summary", {}, `Sorties passées (${passees.length})`),
          h("ul", { class: "sorties" }, passees.map((s) => ligneSortie(s, false)))))));
}

async function pageJour(iso) {
  const sorties = (await stockage.listerSorties()).filter((s) => s.date === iso);
  if (!sorties.length) return pageAbsente();
  return h("div", {},
    h("a", { class: "retour", href: "#/" }, "‹ Calendrier"),
    h("h1", {}, jourLong(deIso(iso))),
    h("ul", { class: "sorties" }, sorties.map((s) => ligneSortie(s, true))));
}

// ---------- Une sortie ----------

async function pageSortie(id, estActuelle) {
  let donnees = await stockage.lireSortie(id);
  if (!donnees) return pageAbsente();
  let choisi = null;
  const tete = h("div", { class: "tete-sortie" });
  const liste = h("div", { class: "circuits" });
  const zoneProposition = h("div", {});
  const zoneCarte = h("div", { class: "carte", role: "region", "aria-label": "Carte des circuits" });
  const vues = new Map();
  let carte;

  function choisir(idCircuit, { cadrer = true, defiler = false } = {}) {
    choisi = idCircuit === choisi && cadrer ? null : idCircuit;
    carte.surligner(choisi, cadrer);
    for (const [k, v] of vues) v.classList.toggle("actif", k === choisi);
    if (defiler && choisi) vues.get(choisi).scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function actualiser() {
    const fraiches = await stockage.lireSortie(id);
    if (!estActuelle()) return;
    if (!fraiches) { location.hash = "#/"; return; }
    donnees = fraiches;
    afficher();
  }

  function carteCircuit(c, i, total, monVote) {
    const { sortie } = donnees;
    const voix = donnees.votes.filter((v) => v.circuit === c.id).length;
    const mien = monVote === c.id;
    const retenu = sortie.retenu === c.id;
    const ouvert = voteOuvert(sortie);
    const voter = (e) => executer(e.currentTarget, async () => {
      if (mien) await stockage.retirerVote(id);
      else await stockage.voter(id, c.id);
      await actualiser();
      annoncer(mien ? "Votre vote est retiré." : `Vote enregistré pour « ${c.nom} ».`);
    });
    const ranger = (e) => executer(e.currentTarget, async () => {
      await rangerCircuit(stockage, c, "");
      annoncer(`« ${c.nom} » est dans la bibliothèque.`);
    });
    const supprimer = () => confirmer("Supprimer ce circuit ?", `« ${c.nom} » et ses votes ne seront plus affichés.`, "Supprimer le circuit", async () => {
      await stockage.supprimerCircuit(id, c.id);
      if (retenu) await stockage.modifierSortie(id, { retenu: null });
      await actualiser();
      annoncer("Circuit supprimé.");
    });
    const retenir = (e) => executer(e.currentTarget, async () => {
      await stockage.modifierSortie(id, retenu ? { retenu: null } : { retenu: c.id, statut: "close" });
      await actualiser();
      annoncer(retenu ? "Ce circuit n'est plus retenu. Le vote reste clos." : `« ${c.nom} » est retenu, le vote est clos.`);
    });
    return h("article", { class: `circuit${retenu ? " retenu" : ""}`, style: `--teinte:${couleur(i)}` },
      retenu && h("p", { class: "bandeau" }, "Circuit choisi pour cette sortie"),
      h("header", {},
        h("span", { class: "plaque", "aria-hidden": "true" }, lettre(i)),
        h("div", {},
          h("h3", {}, c.nom),
          h("p", { class: "auteur" }, `Proposé par ${c.auteur}`))),
      profil(c.points, couleur(i), (p) => carte.pointer(p)),
      chiffres(c),
      c.commentaire && h("p", { class: "commentaire" }, c.commentaire),
      h("div", { class: "resultat" },
        h("div", { class: "jauge", "aria-hidden": "true" }, h("span", { style: `width:${total ? (voix / total) * 100 : 0}%` })),
        h("strong", {}, pluriel(voix, "vote"))),
      h("div", { class: "actions" },
        ouvert && h("button", { class: `bouton ${mien ? "vote" : ""}`, type: "button", "aria-pressed": String(mien), title: mien ? "Cliquer pour retirer votre vote" : null, onclick: voter },
          mien ? "✓ Votre choix" : "Voter pour ce circuit"),
        h("button", { class: "bouton discret", type: "button", onclick: () => ouvrirApercu(c, (t) => garderRevetement(c, t)) }, "Pentes et revêtement"),
        boutonCommentaires(stockage, c),
        h("button", { class: "bouton discret", type: "button", onclick: () => { choisir(c.id); if (choisi) zoneCarte.scrollIntoView({ behavior: "smooth", block: "nearest" }); } }, "Voir sur la carte"),
        h("button", { class: "bouton discret", type: "button", onclick: () => telechargerGpx(c) }, "Télécharger le GPX"),
        stockage.organisateur && h("button", { class: "bouton discret", type: "button", onclick: ranger }, "Garder dans la bibliothèque"),
        stockage.organisateur && h("button", { class: "bouton discret", type: "button", onclick: retenir }, retenu ? "Ne plus retenir" : "Retenir ce circuit"),
        (stockage.organisateur || (c.uid === stockage.uid && ouvert)) && h("button", { class: "bouton discret danger-texte", type: "button", onclick: supprimer }, "Supprimer")));
  }

  // Le revêtement est cherché une fois, par l'auteur ou un organisateur, puis enregistré pour tous.
  const peutGarder = (c) => !c.revetement && (c.uid === stockage.uid || (stockage.organisateur && !stockage.demo));
  async function garderRevetement(c, troncons) {
    if (!peutGarder(c)) return;
    c.revetement = coderTroncons(troncons);
    await stockage.enregistrerRevetement(id, c.id, c.revetement).catch(console.warn);
  }
  async function completerRevetements(circuits) {
    for (const c of circuits.filter((x) => peutGarder(x) && !recherches.has(x.id))) {
      if (!estActuelle()) return;
      recherches.add(c.id);
      try {
        const { troncons, manque } = await chargerRevetement(c.trace, c.points, config);
        if (!manque) await garderRevetement(c, troncons);
      } catch { /* services saturés : nouvel essai à l'ouverture de l'aperçu ou à la prochaine visite */ }
    }
  }

  function barreOrganisateur(s) {
    const basculer = (e) => {
      if (s.statut !== "ouverte" && Date.now() >= s.finVote) {
        annoncer("La date de clôture est passée : repoussez-la pour rouvrir le vote.", true);
        return modifier();
      }
      return executer(e.currentTarget, async () => {
        await stockage.modifierSortie(id, s.statut === "ouverte" ? { statut: "close" } : { statut: "ouverte", retenu: null });
        await actualiser();
      });
    };
    const modifier = () => dialogue("Modifier la sortie", (fermer) => formulaireSortie(s, "Enregistrer", async (champs) => {
      // Repousser la clôture dans le futur rouvre le vote, sauf si un circuit est déjà retenu.
      const rouvrir = champs.finVote > Date.now() && s.finVote <= Date.now() && !s.retenu;
      await stockage.modifierSortie(id, rouvrir ? { ...champs, statut: "ouverte" } : champs);
      fermer();
      await actualiser();
      annoncer("Sortie mise à jour.");
    }));
    return h("div", { class: "actions organisateur" },
      h("button", { class: "bouton discret", type: "button", onclick: modifier }, "Modifier la sortie"),
      h("button", { class: "bouton discret", type: "button", onclick: basculer }, s.statut === "ouverte" ? "Clore le vote" : "Rouvrir le vote"),
      h("button", { class: "bouton discret danger-texte", type: "button", onclick: () => confirmer("Supprimer cette sortie ?", "La sortie, ses circuits et ses votes seront effacés définitivement.", "Supprimer la sortie", async () => {
        await stockage.supprimerSortie(id);
        location.hash = "#/";
        annoncer("Sortie supprimée.");
      }) }, "Supprimer la sortie"));
  }

  function afficher() {
    const { sortie } = donnees;
    const circuits = donnees.circuits.map((c) => ({ ...c, points: etapes(c.trace) }));
    const connus = new Set(circuits.map((c) => c.id));
    donnees.votes = donnees.votes.filter((v) => connus.has(v.circuit)); // votes d'un circuit supprimé
    const monVote = donnees.votes.find((v) => v.uid === stockage.uid)?.circuit;
    const ouvert = voteOuvert(sortie);

    tete.replaceChildren(
      h("a", { class: "retour", href: "#/" }, "‹ Calendrier"),
      h("h1", {}, sortie.titre),
      h("p", { class: "quand" }, [jourLong(deIso(sortie.date)), sortie.heure.replace(/^0?(\d+):/, "$1 h "), sortie.lieu].filter(Boolean).join(" · ")),
      sortie.description ? h("p", { class: "description" }, sortie.description) : "",
      h("p", { class: "cloture" }, etatSortie(sortie), ouvert ? ` jusqu'au ${momentCourt(sortie.finVote)}. Une voix par personne, modifiable jusque-là.` : ""),
      stockage.organisateur ? barreOrganisateur(sortie) : "");

    vues.clear();
    circuits.forEach((c, i) => vues.set(c.id, carteCircuit(c, i, donnees.votes.length, monVote)));
    liste.replaceChildren(
      h("h2", {}, circuits.length ? pluriel(circuits.length, "circuit") : "Aucun circuit pour l'instant"),
      ...vues.values());
    zoneCarte.hidden = !circuits.length;

    const signature = circuits.map((c) => c.id).join();
    if (carte && carte.signature !== signature) {
      carte.signature = signature;
      carte.carte.invalidateSize();
      carte.dessiner(circuits.map((c, i) => ({ id: c.id, points: c.points, nom: c.nom, teinte: couleur(i), repere: lettre(i) })));
      choisi = null;
      carte.surligner(null);
    } else if (choisi) {
      vues.get(choisi)?.classList.add("actif");
    }

    completerRevetements(circuits);

    const peutProposer = ouvert || stockage.organisateur;
    if (!peutProposer) zoneProposition.replaceChildren();
    else if (!zoneProposition.hasChildNodes()) zoneProposition.append(formulaireProposition(id, actualiser));
  }

  const page = h("div", {}, tete, h("div", { class: "vue-sortie" }, h("div", { class: "colonne" }, liste, zoneProposition), zoneCarte));
  page.apresAjout = () => {
    zoneCarte.hidden = false;
    carte = creerCarte(zoneCarte, (c) => choisir(c, { defiler: true }));
    afficher();
    return () => carte.carte.remove();
  };
  return page;
}

function formulaireProposition(id, apres) {
  let circuit = null;
  const apercu = h("div", { class: "apercu" });
  const nom = h("input", { type: "text", required: true, maxlength: 80 });
  const auteur = champPrenom();
  const commentaire = h("textarea", { maxlength: 500, rows: 3 });
  const fichier = entreeGpx({
    required: true,
    onchange: async () => {
      circuit = null;
      fichier.required = true;
      apercu.replaceChildren();
      const f = fichier.files[0];
      if (!f) return;
      try {
        const lu = await lireFichierGpx(f);
        if (fichier.files[0] !== f) return;
        montrer(lu);
      } catch (e) {
        fichier.value = "";
        apercu.append(h("p", { class: "erreur-champ", role: "alert" }, e.message));
      }
    },
  });
  function montrer(c) {
    circuit = c;
    nom.value = c.nom;
    apercu.replaceChildren(profil(etapes(c.trace), "#173f35"), chiffres(c));
  }
  const puiser = (e) => executer(e.currentTarget, () => choisirTrace(stockage, (t) => {
    fichier.value = "";
    fichier.required = false;
    montrer(seulTrace(t));
    commentaire.value = t.commentaire;
  }));
  const envoyer = h("button", { class: "bouton", type: "submit" }, "Envoyer ma proposition");
  const formulaire = h("form", {
    onsubmit: (e) => {
      e.preventDefault();
      if (!circuit) return annoncer("La trace est encore en cours de lecture, patientez un instant.", true);
      if (!nom.value.trim() || !auteur.value.trim()) return annoncer("Indiquez un nom de circuit et votre prénom.", true);
      executer(envoyer, async () => {
        await stockage.proposer(id, {
          ...circuit, nom: nom.value.trim(), auteur: auteur.value.trim(), commentaire: commentaire.value.trim(),
        }, stockage.organisateur ? "organisateur" : "usager");
        retenirPrenom(auteur.value.trim());
        const prenom = auteur.value;
        formulaire.reset();
        auteur.value = prenom;
        circuit = null;
        fichier.required = true;
        apercu.replaceChildren();
        await apres();
        annoncer("Votre circuit est ajouté. Vous pouvez voter pour lui.");
      });
    },
  },
    champ("Fichier GPX", fichier, `${AIDE_GPX} Après l'envoi, il est comparé aux cartes OpenStreetMap et IGN pour connaître le revêtement.`),
    h("p", {}, h("button", { class: "bouton discret", type: "button", onclick: puiser }, "Ou choisir dans la bibliothèque")),
    apercu,
    champ("Nom du circuit", nom),
    champ("Votre prénom ou pseudo", auteur),
    champ("Commentaire (facultatif)", commentaire),
    envoyer);
  return h("section", { class: "proposition" },
    h("h2", {}, "Proposer un autre circuit"),
    h("p", {}, "Importez une trace GPX ou reprenez-en une de la bibliothèque : elle s'ajoute aussitôt aux circuits soumis au vote."),
    formulaire);
}

// ---------- Organisateur ----------

function formulaireSortie(s, libelle, enregistrer, avecFichiers = false) {
  const date = h("input", { type: "date", required: true, value: s?.date ?? "" });
  const heure = h("input", { type: "time", value: s?.heure ?? "09:00" });
  const titre = h("input", { type: "text", required: true, maxlength: 80, value: s?.titre ?? "", placeholder: "Sortie longue du dimanche" });
  const lieu = h("input", { type: "text", maxlength: 120, value: s?.lieu ?? "", placeholder: "Parking du col" });
  const description = h("textarea", { maxlength: 1000, rows: 3, value: s?.description ?? "" });
  const fin = h("input", { type: "datetime-local", required: true, value: s ? versChampMoment(s.finVote) : "" });
  const fichiers = entreeGpx({ multiple: true });
  const puisees = new Map(); // traces reprises de la bibliothèque
  const listePuisees = h("ul", { class: "puisees" });
  const montrerPuisees = () => listePuisees.replaceChildren(...[...puisees.values()].map((t) => h("li", {}, t.nom,
    h("button", { class: "bouton discret", type: "button", "aria-label": `Retirer ${t.nom}`, onclick: () => { puisees.delete(t.id); montrerPuisees(); } }, "Retirer"))));
  const puiser = (e) => executer(e.currentTarget, () => choisirTrace(stockage, (t) => { puisees.set(t.id, t); montrerPuisees(); }));
  let finChoisie = Boolean(s);
  fin.addEventListener("input", () => { finChoisie = true; });
  date.addEventListener("input", () => { if (!finChoisie && date.value) fin.value = clotureParDefaut(date.value); });
  const envoyer = h("button", { class: "bouton", type: "submit" }, libelle);
  return h("form", {
    onsubmit: (e) => {
      e.preventDefault();
      executer(envoyer, async () => {
        if (!titre.value.trim()) throw new Error("Donnez un titre à la sortie.");
        const circuits = [...puisees.values()].map((t) => ({ ...seulTrace(t), auteur: "Organisateur", commentaire: t.commentaire }));
        for (const f of fichiers.files) {
          circuits.push({ ...(await lireFichierGpx(f)), auteur: "Organisateur", commentaire: "" });
        }
        await enregistrer({
          date: date.value, heure: heure.value, titre: titre.value.trim(), lieu: lieu.value.trim(),
          description: description.value.trim(), finVote: new Date(fin.value).getTime(),
        }, circuits);
      });
    },
  },
    h("div", { class: "duo" }, champ("Date", date), champ("Heure de départ", heure)),
    champ("Titre", titre),
    champ("Lieu de rendez-vous", lieu),
    champ("Description (facultatif)", description),
    champ("Clôture du vote", fin, "Après ce moment, plus de vote ni de proposition."),
    avecFichiers && champ("Circuits proposés (GPX)", fichiers, "Vous pouvez choisir plusieurs fichiers à la fois. Chaque circuit prend le nom inscrit dans le GPX."),
    avecFichiers && h("div", { class: "champ" }, h("button", { class: "bouton discret", type: "button", onclick: puiser }, "Ajouter depuis la bibliothèque"), listePuisees),
    envoyer);
}

async function pageOrganisateur() {
  if (stockage.organisateur) {
    return h("div", { class: "etroit" },
      h("h1", {}, "Ajouter une sortie"),
      h("p", { class: "chapeau" }, "Pour modifier, clore ou supprimer une sortie, ouvrez-la depuis le calendrier."),
      h("section", { class: "panneau" }, formulaireSortie(null, "Publier la sortie", async (champs, circuits) => {
        const id = await stockage.creerSortie({ ...champs, statut: "ouverte", retenu: null }, circuits);
        const d = deIso(champs.date);
        moisAffiche = { annee: d.getFullYear(), mois: d.getMonth() };
        location.hash = `#/sortie/${id}`;
        annoncer("Sortie publiée.");
      }, true)),
      h("button", { class: "bouton discret", type: "button", onclick: (e) => executer(e.currentTarget, async () => { await stockage.deconnexion(); await naviguer(); }) }, "Se déconnecter"));
  }
  if (stockage.demo) {
    return h("div", { class: "etroit" },
      h("h1", {}, "Espace organisateur"),
      h("p", {}, "En démonstration, aucun mot de passe n'est demandé."),
      h("button", { class: "bouton", type: "button", onclick: async () => { await stockage.connexion(); await naviguer(); } }, "Essayer comme organisateur"));
  }
  if (stockage.compte) {
    return h("div", { class: "etroit" },
      h("h1", {}, "Compte non autorisé"),
      h("p", {}, `Vous êtes connecté avec ${stockage.compte}, mais ce compte n'est pas organisateur. Pour l'autoriser, ajoutez dans Firestore un document portant cet identifiant à la collection « admins » :`),
      h("p", {}, h("code", {}, stockage.uid)),
      h("button", { class: "bouton", type: "button", onclick: () => location.reload() }, "Vérifier à nouveau"), " ",
      h("button", { class: "bouton discret", type: "button", onclick: (e) => executer(e.currentTarget, async () => { await stockage.deconnexion(); await naviguer(); }) }, "Se déconnecter"));
  }
  const email = h("input", { type: "email", required: true, autocomplete: "username" });
  const mdp = h("input", { type: "password", required: true, autocomplete: "current-password" });
  const entrer = h("button", { class: "bouton", type: "submit" }, "Se connecter");
  return h("div", { class: "etroit" },
    h("h1", {}, "Espace organisateur"),
    h("p", { class: "chapeau" }, "Réservé à la gestion des sorties. Pour voter ou proposer un circuit, aucun compte n'est nécessaire."),
    h("form", { class: "panneau", onsubmit: (e) => { e.preventDefault(); executer(entrer, async () => { await stockage.connexion(email.value.trim(), mdp.value); await naviguer(); }); } },
      champ("Adresse e-mail", email), champ("Mot de passe", mdp), entrer));
}

// ---------- Navigation ----------

const pageAbsente = () => h("div", {},
  h("h1", {}, "Page introuvable"),
  h("p", {}, "Cette sortie n'existe pas ou a été supprimée. ", h("a", { href: "#/" }, "Revenir au calendrier")));

let passage = 0;
async function naviguer(premiere = false) {
  const numero = ++passage;
  const estActuelle = () => numero === passage;
  const [, nom, valeur] = location.hash.split("/");
  let page;
  try {
    if (!nom) page = await pageAccueil();
    else if (nom === "sortie" && valeur) page = await pageSortie(valeur, estActuelle);
    else if (nom === "jour" && valeur) page = await pageJour(valeur);
    else if (nom === "bibliotheque") page = await pageBibliotheque(stockage, estActuelle);
    else if (nom === "creer") page = await pageCreation(stockage);
    else if (nom === "organisateur") page = await pageOrganisateur();
    else page = pageAbsente();
  } catch (e) {
    console.error(e);
    page = h("div", {}, h("h1", {}, "Le chargement a échoué"), h("p", {}, e.message),
      h("button", { class: "bouton", type: "button", onclick: () => naviguer() }, "Réessayer"));
  }
  if (!estActuelle()) return;
  for (const d of document.querySelectorAll("dialog")) d.close(); // retour arrière avec une fenêtre ouverte
  nettoyer?.();
  nettoyer = null;
  contenu.replaceChildren(page);
  nettoyer = page.apresAjout?.() ?? null;
  const titre = contenu.querySelector("h1").textContent;
  document.title = nom ? `${titre} | Traces de trails` : "Traces de trails";
  for (const a of document.querySelectorAll(".entete nav a")) {
    const cible = a.getAttribute("href").slice(2);
    const ici = cible === (["bibliotheque", "creer", "organisateur"].includes(nom) ? nom : "");
    if (ici) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  if (premiere !== true) {
    window.scrollTo(0, 0);
    contenu.focus({ preventScroll: true });
  }
}

document.querySelector(".evitement").addEventListener("click", (e) => { e.preventDefault(); contenu.focus(); });

try {
  const module = config.firebase ? "./stockage-firebase.js" : "./stockage-demo.js";
  stockage = await (await import(module)).creerStockage(config);
  document.getElementById("demo").hidden = !stockage.demo;
  window.addEventListener("hashchange", () => naviguer());
  await naviguer(true);
} catch (e) {
  console.error(e);
  contenu.replaceChildren(h("h1", {}, "Le site n'a pas pu démarrer"), h("p", {}, "Vérifiez votre connexion, puis rechargez la page."));
}
