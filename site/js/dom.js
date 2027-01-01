// Petites aides d'affichage. Tout texte passe par des nœuds texte : rien n'est interprété comme du HTML.
const SVG = "http://www.w3.org/2000/svg";

function remplir(el, attributs, enfants) {
  for (const [k, v] of Object.entries(attributs ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...enfants.flat(Infinity).filter((e) => e !== null && e !== undefined && e !== false));
  return el;
}
export const h = (nom, attributs, ...enfants) => remplir(document.createElement(nom), attributs, enfants);
export const s = (nom, attributs, ...enfants) => remplir(document.createElementNS(SVG, nom), attributs, enfants);

let minuterie;
export function annoncer(message, erreur = false) {
  const zone = document.getElementById("annonce");
  zone.textContent = message;
  zone.classList.toggle("erreur", erreur);
  zone.classList.add("visible");
  clearTimeout(minuterie);
  minuterie = setTimeout(() => zone.classList.remove("visible"), erreur ? 8000 : 4000);
}

/** Exécute une action en bloquant son bouton, et affiche l'erreur éventuelle. Renvoie true si elle a réussi. */
export async function executer(bouton, action) {
  if (bouton.disabled) return false;
  bouton.disabled = true;
  try {
    await action();
    return true;
  } catch (e) {
    annoncer(e.message, true);
    return false;
  } finally {
    bouton.disabled = false;
  }
}

export function champ(libelle, entree, aide) {
  return h("label", { class: "champ" }, h("span", {}, libelle), entree, aide && h("small", {}, aide));
}

/** Ouvre une boîte de dialogue ; « contenu » reçoit la fonction de fermeture. */
export function dialogue(titre, contenu, { classe, ouverture, fermeture } = {}) {
  const d = h("dialog", { "aria-label": titre, class: classe });
  d.append(h("h2", {}, titre), contenu(() => d.close()));
  d.addEventListener("close", () => { fermeture?.(); d.remove(); });
  document.body.append(d);
  d.showModal();
  ouverture?.();
}

export function confirmer(titre, texte, libelle, action) {
  dialogue(titre, (fermer) =>
    h("div", {},
      h("p", {}, texte),
      h("div", { class: "actions" },
        h("button", { class: "bouton danger", type: "button", onclick: async (e) => { if (await executer(e.currentTarget, action)) fermer(); } }, libelle),
        h("button", { class: "bouton discret", type: "button", onclick: fermer }, "Annuler"))));
}
