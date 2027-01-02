// Aides partagées entre le calendrier et la bibliothèque.
import { lireGpx, TAILLE_MAX_FICHIER, versGpx } from "./gpx.js";
import { h } from "./dom.js";

export const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? "s" : ""}`;
export const voteOuvert = (s) => s.statut === "ouverte" && Date.now() < s.finVote;

export const AIDE_GPX = "Le tracé sera public. Si le départ est chez vous, coupez le début avant l'envoi. Les horaires et le cardio ne sont pas conservés.";

// Pas de filtre strict sur le type : certains téléphones ne reconnaissent pas l'extension .gpx.
export const entreeGpx = (attributs) => h("input", { type: "file", ...attributs });

export async function lireFichierGpx(fichier) {
  if (fichier.size > TAILLE_MAX_FICHIER) throw new Error(`« ${fichier.name} » dépasse 15 Mo.`);
  try {
    const c = lireGpx(await fichier.text());
    return { ...c, nom: c.nom || fichier.name.replace(/\.gpx$/i, "").slice(0, 80) };
  } catch (e) {
    throw new Error(`« ${fichier.name} » : ${e.message}`);
  }
}

export function telechargerGpx(c) {
  const url = URL.createObjectURL(new Blob([versGpx(c.nom, c.trace)], { type: "application/gpx+xml" }));
  const nom = c.nom.normalize("NFD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "circuit";
  h("a", { href: url, download: `${nom}.gpx` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Ce qui décrit le tracé lui-même, sans son auteur ni ses dates. */
export const seulTrace = ({ nom, distance, dplus, dmoins, trace }) => ({ nom, distance, dplus, dmoins, trace });

/** Champ « prénom », prérempli avec la dernière valeur utilisée sur cet appareil. */
export function champPrenom() {
  const entree = h("input", { type: "text", required: true, maxlength: 40, autocomplete: "given-name" });
  try { entree.value = localStorage.getItem("prenom") ?? ""; } catch { /* stockage bloqué */ }
  return entree;
}
export function retenirPrenom(prenom) {
  try { localStorage.setItem("prenom", prenom); } catch { /* stockage bloqué */ }
}
