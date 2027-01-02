// Commentaires des usagers. Ils suivent le tracé : les mêmes s'affichent dans la bibliothèque et dans chaque sortie.
import { cleTrace } from "./gpx.js";
import { champPrenom, pluriel, retenirPrenom } from "./commun.js";
import { jourMoisAnnee } from "./dates.js";
import { annoncer, champ, confirmer, dialogue, executer, h } from "./dom.js";

const nombres = new Map(); // clé du tracé → nombre affiché, pour ne pas recompter à chaque filtre

/** Bouton « Commentaires (n) », qui ouvre la discussion du circuit. */
export function boutonCommentaires(stockage, c) {
  const cle = cleTrace(c.trace);
  const bouton = h("button", { class: "bouton discret", type: "button", onclick: () => executer(bouton, () => ouvrir(stockage, c, cle, libeller)) });
  function libeller(n) {
    if (n !== undefined) nombres.set(cle, n);
    bouton.textContent = nombres.get(cle) ? `Commentaires (${nombres.get(cle)})` : "Commenter";
  }
  libeller();
  if (!nombres.has(cle)) stockage.compterCommentaires(cle).then(libeller).catch(() => {});
  return bouton;
}

async function ouvrir(stockage, c, cle, compter) {
  let messages = await stockage.listerCommentaires(cle);
  const titre = h("p", { class: "note", "aria-live": "polite" });
  const liste = h("ol", { class: "messages" });

  const actualiser = async () => { messages = await stockage.listerCommentaires(cle); afficher(); };
  function afficher() {
    compter(messages.length);
    titre.textContent = messages.length ? pluriel(messages.length, "commentaire") : "Aucun commentaire pour l'instant. Donnez le premier avis.";
    liste.replaceChildren(...messages.map((m) => h("li", {},
      h("p", { class: "signature" }, h("strong", {}, m.auteur), ` · ${jourMoisAnnee(new Date(m.creeLe))}`),
      h("p", { class: "texte" }, m.texte),
      (stockage.organisateur || m.uid === stockage.uid) && h("button", {
        class: "lien danger-texte", type: "button", "aria-label": `Supprimer le commentaire de ${m.auteur}`,
        onclick: () => confirmer("Supprimer ce commentaire ?", `« ${m.texte.slice(0, 120)}${m.texte.length > 120 ? "…" : ""} »`, "Supprimer le commentaire", async () => {
          await stockage.supprimerCommentaire(cle, m.id);
          await actualiser();
          annoncer("Commentaire supprimé.");
        }),
      }, "Supprimer"))));
  }
  afficher();

  const auteur = champPrenom();
  const texte = h("textarea", { required: true, maxlength: 1000, rows: 3, placeholder: "État du terrain, difficulté, points d'eau…" });
  const envoyer = h("button", { class: "bouton", type: "submit" }, "Publier le commentaire");
  const formulaire = h("form", {
    onsubmit: (e) => {
      e.preventDefault();
      executer(envoyer, async () => {
        const message = { auteur: auteur.value.trim(), texte: texte.value.trim() };
        if (!message.auteur || !message.texte) throw new Error("Écrivez un commentaire et indiquez votre prénom.");
        await stockage.commenter(cle, message);
        retenirPrenom(message.auteur);
        texte.value = "";
        await actualiser();
        annoncer("Commentaire publié.");
      });
    },
  },
    champ("Votre commentaire", texte, "Visible par tous, dans la bibliothèque et dans chaque sortie qui propose ce circuit."),
    champ("Votre prénom ou pseudo", auteur),
    envoyer);
  dialogue(c.nom, (fermer) => h("div", {},
    h("button", { class: "fermer", type: "button", "aria-label": "Fermer", onclick: fermer }, "×"), titre, liste, formulaire), { classe: "discussion" });
}
