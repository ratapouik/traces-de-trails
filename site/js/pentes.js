// Découpage d'une trace en sections et pentes moyennes. Les points portent leur distance cumulée « m ».
import { denivele } from "./gpx.js";

export const LONGUEURS = [100, 200, 500, 1000, 2000, 5000];

// Échelle divergente : bleu en descente, gris à plat, orangé en montée.
export const CLASSES_PENTE = [
  { max: -20, couleur: "#0d4a8a", nom: "Descente de plus de 20 %" },
  { max: -10, couleur: "#3f83c4", nom: "Descente de 10 à 20 %" },
  { max: -3, couleur: "#a5c8e8", nom: "Descente de 3 à 10 %" },
  { max: 3, couleur: "#cfd5cf", nom: "Presque plat" },
  { max: 10, couleur: "#f3b58f", nom: "Montée de 3 à 10 %" },
  { max: 20, couleur: "#d96b34", nom: "Montée de 10 à 20 %" },
  { max: Infinity, couleur: "#93300f", nom: "Montée de plus de 20 %" },
];
export const classePente = (p) => CLASSES_PENTE.find((c) => p <= c.max);

/** Point interpolé à la distance m. */
export function pointA(points, m) {
  let a = 0;
  let b = points.length - 1;
  while (b - a > 1) {
    const c = (a + b) >> 1;
    if (points[c].m <= m) a = c;
    else b = c;
  }
  const [p, q] = [points[a], points[b]];
  const t = q.m > p.m ? Math.max(0, Math.min(1, (m - p.m) / (q.m - p.m))) : 0;
  return {
    lat: p.lat + (q.lat - p.lat) * t,
    lon: p.lon + (q.lon - p.lon) * t,
    ele: p.ele === null ? null : p.ele + (q.ele - p.ele) * t,
    m,
  };
}

/** Portion de trace entre deux distances, extrémités interpolées. */
export const portion = (points, debut, fin) => [
  pointA(points, debut),
  ...points.filter((p) => p.m > debut && p.m < fin),
  pointA(points, fin),
];

/** Sections de longueur donnée ; un reste trop court rejoint la dernière section. */
export function sections(points, longueur) {
  const total = points.at(-1).m;
  const nb = Math.max(1, Math.floor(total / longueur + 0.5));
  return Array.from({ length: nb }, (_, i) => {
    const debut = i * longueur;
    const fin = i === nb - 1 ? total : debut + longueur;
    const pts = portion(points, debut, fin);
    const { plus, moins } = denivele(pts.map((p) => p.ele));
    return { debut, fin, pente: ((pts.at(-1).ele - pts[0].ele) / (fin - debut)) * 100, plus, moins, points: pts };
  });
}
