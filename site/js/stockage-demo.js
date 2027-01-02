// Mode démonstration : mêmes fonctions que Firebase, mais tout reste dans ce navigateur.
import { cleTrace, encoder, distance, denivele } from "./gpx.js";
import { clotureParDefaut, versIso } from "./dates.js";

const CLE = "traces-de-trails-demo";

/** Boucle imaginaire, à but d'illustration uniquement. */
function boucle(nom, auteur, commentaire, { rayon, graine, base, relief, origine = "organisateur", depart = [45.36, 5.78] }) {
  const points = [];
  for (let i = 0; i <= 400; i++) {
    const a = (i / 400) * 2 * Math.PI;
    const r = rayon * (1 + 0.28 * Math.sin(2 * a + graine) + 0.14 * Math.sin(5 * a + graine * 2) + 0.04 * Math.sin(17 * a));
    points.push({
      lat: depart[0] + r * (Math.sin(a + graine) - Math.sin(graine)),
      lon: depart[1] + 1.42 * r * (Math.cos(a + graine) - Math.cos(graine)),
      ele: Math.round(base + relief * (0.6 * (1 - Math.cos(a)) + 0.22 * Math.sin(3 * a + graine) + 0.07 * Math.sin(11 * a)) - relief * 0.22 * Math.sin(graine)),
    });
  }
  let m = 0;
  for (let i = 1; i < points.length; i++) m += distance(points[i - 1], points[i]);
  const d = denivele(points.map((p) => p.ele));
  return { nom, auteur, commentaire, distance: Math.round(m), dplus: d.plus, dmoins: d.moins, trace: encoder(points), origine, uid: "exemple" };
}

function exemples() {
  const jour = (n) => {
    const d = new Date();
    d.setDate(d.getDate() + n + ((7 - new Date(Date.now() + n * 864e5).getDay()) % 7));
    return versIso(d);
  };
  const A = boucle("Boucle des crêtes", "Organisateur", "Montée régulière puis long passage en crête. Exemple fictif : ne pas suivre sur le terrain.", { rayon: 0.022, graine: 0.6, base: 620, relief: 560 });
  const B = boucle("Tour des deux vallons", "Organisateur", "Plus roulant, accessible à tous. Exemple fictif : ne pas suivre sur le terrain.", { rayon: 0.016, graine: 2.3, base: 480, relief: 260 });
  const C = boucle("Le grand balcon", "Camille", "Je propose plus long, avec deux ravitos possibles. Exemple fictif.", { rayon: 0.03, graine: 4.1, base: 700, relief: 720, origine: "usager" });
  const sorties = [
    [jour(6), "Sortie longue du dimanche", "Parking du col", [A, B, C], [0, 2, 2, 1, 2, 0]],
    [jour(20), "Initiation trail", "Place du village", [B], [0]],
    [jour(34), "Gros dénivelé", "À définir selon le circuit", [C, A], []],
    [jour(-20), "Reprise en douceur", "Parking du col", [B, A], [0, 0, 1]],
  ];
  const D = boucle("Tour du lac", "Camille", "Presque plat, idéal pour reprendre. Exemple fictif.", { rayon: 0.011, graine: 1.4, base: 440, relief: 90, depart: [45.43, 5.9] });
  const E = boucle("Traversée des alpages", "Organisateur", "Longue journée en altitude. Exemple fictif : ne pas suivre sur le terrain.", { rayon: 0.036, graine: 5.2, base: 900, relief: 880, depart: [45.3, 5.93] });
  return {
    organisateur: false,
    commentaires: {
      [cleTrace(A.trace)]: [
        { id: "m0", uid: "exemple", auteur: "Camille", texte: "Passage boueux après la pluie, prévoyez des chaussures qui accrochent.", creeLe: Date.now() - 6 * 864e5 },
        { id: "m1", uid: "exemple", auteur: "Karim", texte: "Superbe vue en haut. Pas d'eau sur le parcours.", creeLe: Date.now() - 2 * 864e5 },
      ],
    },
    traces: [[A, "Chartreuse"], [B, "Chartreuse"], [D, "Cluse de Chambéry"], [E, "Grésivaudan"]].map(([{ origine, ...t }, lieu], i) => ({ ...t, lieu, id: `trace${i}`, creeLe: i })),
    sorties: sorties.map(([date, titre, lieu, circuits, votes], n) => ({
      id: `exemple${n}`,
      date, titre, lieu, heure: "09:00", description: "Sortie d'exemple, pour découvrir le site.",
      statut: n === 3 ? "close" : "ouverte",
      retenu: n === 3 ? "e3c0" : null,
      finVote: new Date(clotureParDefaut(date)).getTime(),
      circuits: circuits.map((c, i) => ({ ...c, id: `e${n}c${i}`, creeLe: i })),
      votes: votes.map((c, i) => ({ uid: `exemple${i}`, circuit: `e${n}c${c}` })),
    })),
  };
}

export async function creerStockage() {
  let etat;
  try {
    etat = JSON.parse(localStorage.getItem(CLE));
  } catch { /* stockage indisponible ou abîmé : on repart des exemples */ }
  etat ??= exemples();
  etat.traces ??= exemples().traces; // démonstration enregistrée avant la bibliothèque
  etat.commentaires ??= exemples().commentaires;
  const MOI = "moi";
  const sauver = () => {
    try {
      localStorage.setItem(CLE, JSON.stringify(etat));
    } catch {
      throw new Error("Le navigateur n'a pas pu enregistrer la démonstration (mémoire pleine ou bloquée).");
    }
  };
  const trouver = (id) => etat.sorties.find((s) => s.id === id);
  const sans = ({ circuits, votes, ...s }) => s;
  const ouverte = (id) => {
    const s = trouver(id);
    if (!s || s.statut !== "ouverte" || Date.now() >= s.finVote) throw new Error("Le vote est clos pour cette sortie.");
    return s;
  };
  const complet = (c, origine) => ({ ...c, origine, uid: MOI, id: crypto.randomUUID(), creeLe: Date.now() });

  return {
    demo: true,
    uid: MOI,
    compte: null,
    get organisateur() { return etat.organisateur; },
    async listerSorties() { return etat.sorties.map(sans); },
    async compter(id) {
      const s = trouver(id);
      return { circuits: s.circuits.length, votes: s.votes.length };
    },
    async lireSortie(id) {
      const s = trouver(id);
      return s ? structuredClone({ sortie: sans(s), circuits: s.circuits, votes: s.votes }) : null;
    },
    async voter(id, circuit) {
      const s = ouverte(id);
      s.votes = [...s.votes.filter((v) => v.uid !== MOI), { uid: MOI, circuit }];
      sauver();
    },
    async retirerVote(id) {
      const s = ouverte(id);
      s.votes = s.votes.filter((v) => v.uid !== MOI);
      sauver();
    },
    async proposer(id, circuit, origine) {
      (origine === "organisateur" ? trouver(id) : ouverte(id)).circuits.push(complet(circuit, origine));
      sauver();
    },
    async enregistrerRevetement(id, circuit, revetement) {
      const c = trouver(id)?.circuits.find((x) => x.id === circuit);
      if (c) c.revetement = revetement;
      sauver();
    },
    async supprimerCircuit(id, circuit) {
      const s = trouver(id);
      s.circuits = s.circuits.filter((c) => c.id !== circuit);
      sauver();
    },
    async creerSortie(sortie, circuits) {
      const id = crypto.randomUUID();
      etat.sorties.push({ ...sortie, id, votes: [], circuits: circuits.map((c) => complet(c, "organisateur")) });
      sauver();
      return id;
    },
    async modifierSortie(id, champs) { Object.assign(trouver(id), champs); sauver(); },
    async supprimerSortie(id) { etat.sorties = etat.sorties.filter((s) => s.id !== id); sauver(); },
    async listerTraces() { return structuredClone(etat.traces); },
    async ajouterTraces(traces) {
      etat.traces.push(...traces.map((t) => ({ ...t, uid: MOI, id: crypto.randomUUID(), creeLe: Date.now() })));
      sauver();
    },
    async garderRevetementTrace(id, revetement) {
      const t = etat.traces.find((x) => x.id === id);
      if (t) t.revetement = revetement;
      sauver();
    },
    async supprimerTrace(id) { etat.traces = etat.traces.filter((t) => t.id !== id); sauver(); },
    async compterCommentaires(cle) { return etat.commentaires[cle]?.length ?? 0; },
    async listerCommentaires(cle) { return structuredClone(etat.commentaires[cle] ?? []); },
    async commenter(cle, message) {
      (etat.commentaires[cle] ??= []).push({ ...message, uid: MOI, id: crypto.randomUUID(), creeLe: Date.now() });
      sauver();
    },
    async supprimerCommentaire(cle, id) {
      etat.commentaires[cle] = etat.commentaires[cle].filter((m) => m.id !== id);
      sauver();
    },
    async connexion() { etat.organisateur = true; sauver(); },
    async deconnexion() { etat.organisateur = false; sauver(); },
  };
}
