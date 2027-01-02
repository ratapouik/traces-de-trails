// Les dates de sortie sont des textes « AAAA-MM-JJ », sans fuseau horaire.
const deux = (n) => String(n).padStart(2, "0");

export const versIso = (d) => `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
export const deIso = (iso) => new Date(`${iso}T12:00:00`);
export const aujourdhui = () => versIso(new Date());

const format = (options) => {
  const f = new Intl.DateTimeFormat("fr-FR", options);
  return (d) => f.format(d);
};
export const jourLong = format({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const jourMoisAnnee = format({ day: "numeric", month: "long", year: "numeric" });
export const jourSemaine = format({ weekday: "short" });
export const moisCourt = format({ month: "short" });
export const moisAnnee = format({ month: "long", year: "numeric" });
export const momentCourt = format({
  weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});

/** Valeur d'un champ datetime-local. */
export const versChampMoment = (ms) => {
  const d = new Date(ms);
  return `${versIso(d)}T${deux(d.getHours())}:${deux(d.getMinutes())}`;
};

/** Clôture proposée par défaut : la veille de la sortie à 20 h. */
export function clotureParDefaut(iso) {
  const d = deIso(iso);
  d.setDate(d.getDate() - 1);
  return `${versIso(d)}T20:00`;
}

/** Cases d'un mois, semaines commençant le lundi ; null hors du mois. */
export function casesDuMois(annee, mois) {
  const decalage = (new Date(annee, mois, 1).getDay() + 6) % 7;
  const nb = new Date(annee, mois + 1, 0).getDate();
  const cases = Array(decalage).fill(null);
  for (let j = 1; j <= nb; j++) cases.push(`${annee}-${deux(mois + 1)}-${deux(j)}`);
  while (cases.length % 7) cases.push(null);
  return cases;
}
