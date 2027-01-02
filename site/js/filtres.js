// Recherche, filtre et tri des traces de la bibliothèque. Aucune dépendance au reste du site.
export const TRANCHES = [
  ["", "Toutes", 0, Infinity],
  ["0-10", "Moins de 10 km", 0, 10000],
  ["10-20", "10 à 20 km", 10000, 20000],
  ["20-30", "20 à 30 km", 20000, 30000],
  ["30-", "30 km et plus", 30000, Infinity],
];
export const TRIS = [
  ["recent", "Plus récentes", (a, b) => b.creeLe - a.creeLe],
  ["court", "Plus courtes", (a, b) => a.distance - b.distance],
  ["long", "Plus longues", (a, b) => b.distance - a.distance],
  ["plat", "Moins de dénivelé", (a, b) => (a.dplus ?? Infinity) - (b.dplus ?? Infinity) || 0],
  ["nom", "Nom", (a, b) => a.nom.localeCompare(b.nom, "fr")],
];

const simple = (t) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Chaque mot cherché doit figurer dans le nom, le secteur, l'auteur ou le commentaire. */
export function filtrer(traces, { texte = "", tranche = "", tri = "recent" } = {}) {
  const mots = simple(texte).split(/\s+/).filter(Boolean);
  const [, , min, max] = TRANCHES.find(([cle]) => cle === tranche);
  const [, , ordre] = TRIS.find(([cle]) => cle === tri);
  return traces
    .filter((t) => t.distance >= min && t.distance < max)
    .filter((t) => {
      const ou = simple([t.nom, t.lieu, t.auteur, t.commentaire].join(" "));
      return mots.every((m) => ou.includes(m));
    })
    .sort(ordre);
}
