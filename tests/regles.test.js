import test, { after, before, beforeEach } from "node:test";
import { readFileSync } from "node:fs";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc } from "firebase/firestore";

let env;
const dans = (h) => Timestamp.fromMillis(Date.now() + h * 3600e3);
const sortie = (plus = {}) => ({
  date: "2030-05-12", heure: "09:00", titre: "Sortie", lieu: "", description: "",
  statut: "ouverte", retenu: null, finVote: dans(24), ...plus,
});
const circuit = (uid, plus = {}) => ({
  nom: "Boucle", auteur: "Léa", commentaire: "", distance: 12000, dplus: 400, dmoins: null,
  trace: "Eabcdefgh", origine: "usager", uid, creeLe: serverTimestamp(), ...plus,
});
const bdd = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-traces",
    firestore: { rules: readFileSync("firestore.rules", "utf8") },
  });
});
after(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore();
    await setDoc(doc(d, "admins/chef"), {});
    await setDoc(doc(d, "sorties/s"), sortie());
    await setDoc(doc(d, "sorties/finie"), sortie({ finVote: dans(-1) }));
    await setDoc(doc(d, "sorties/close"), sortie({ statut: "close" }));
    for (const s of ["s", "finie", "close"]) await setDoc(doc(d, `sorties/${s}/circuits/c`), circuit("lea"));
  });
});

test("tout le monde lit, seul un organisateur gère les sorties", async () => {
  await assertSucceeds(getDoc(doc(bdd(), "sorties/s")));
  await assertSucceeds(setDoc(doc(bdd("chef"), "sorties/n"), sortie()));
  await assertSucceeds(updateDoc(doc(bdd("chef"), "sorties/s"), { statut: "close", retenu: "c" }));
  await assertFails(setDoc(doc(bdd("lea"), "sorties/n2"), sortie()));
  await assertFails(deleteDoc(doc(bdd("lea"), "sorties/s")));
  await assertFails(setDoc(doc(bdd("chef"), "sorties/n3"), sortie({ date: "12/05/2030" })));
});

test("personne ne se nomme organisateur", async () => {
  await assertFails(setDoc(doc(bdd("lea"), "admins/lea"), {}));
  await assertFails(getDoc(doc(bdd("lea"), "admins/chef")));
  await assertSucceeds(getDoc(doc(bdd("lea"), "admins/lea")));
});

test("vote : une voix, la sienne, pour un circuit existant, avant la clôture", async () => {
  await assertSucceeds(setDoc(doc(bdd("bob"), "sorties/s/votes/bob"), { circuit: "c" }));
  await assertSucceeds(deleteDoc(doc(bdd("bob"), "sorties/s/votes/bob")));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/s/votes/lea"), { circuit: "c" }));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/s/votes/bob"), { circuit: "absent" }));
  await assertFails(setDoc(doc(bdd(), "sorties/s/votes/x"), { circuit: "c" }));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/finie/votes/bob"), { circuit: "c" }));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/close/votes/bob"), { circuit: "c" }));
});

test("proposition : valide, à son nom, avant la clôture", async () => {
  await assertSucceeds(setDoc(doc(bdd("bob"), "sorties/s/circuits/n"), circuit("bob")));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/s/circuits/n1"), circuit("lea")));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/s/circuits/n2"), circuit("bob", { origine: "organisateur" })));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/s/circuits/n3"), circuit("bob", { trace: "x".repeat(120001) })));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/finie/circuits/n"), circuit("bob")));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/absente/circuits/n"), circuit("bob")));
  await assertSucceeds(setDoc(doc(bdd("chef"), "sorties/close/circuits/n"), circuit("chef", { origine: "organisateur" })));
});

test("circuit : jamais modifié, supprimé par son auteur ou un organisateur", async () => {
  await assertFails(updateDoc(doc(bdd("lea"), "sorties/s/circuits/c"), { nom: "Autre" }));
  await assertFails(deleteDoc(doc(bdd("bob"), "sorties/s/circuits/c")));
  await assertSucceeds(deleteDoc(doc(bdd("lea"), "sorties/s/circuits/c")));
  await assertFails(deleteDoc(doc(bdd("lea"), "sorties/close/circuits/c")));
  await assertSucceeds(deleteDoc(doc(bdd("chef"), "sorties/close/circuits/c")));
});

test("revêtement : ajouté une fois, par l'auteur ou un organisateur, sans rien changer d'autre", async () => {
  const c = (uid, s = "s") => doc(bdd(uid), `sorties/${s}/circuits/c`);
  await assertFails(updateDoc(c("bob"), { revetement: "d500" }));
  await assertFails(updateDoc(c("lea"), { revetement: "d500", nom: "Autre" }));
  await assertFails(updateDoc(c("lea"), { revetement: "x".repeat(20001) }));
  await assertSucceeds(updateDoc(c("lea"), { revetement: "d500" }));
  await assertFails(updateDoc(c("lea"), { revetement: "t500" }));
  await assertSucceeds(updateDoc(c("chef", "close"), { revetement: "d500" }));
});

test("bibliothèque : lue par tous, enrichie par chacun à son nom, nettoyée par l'auteur ou un organisateur", async () => {
  const trace = (uid, plus = {}) => {
    const { origine, ...c } = circuit(uid);
    return { ...c, lieu: "Chartreuse", ...plus };
  };
  const t = (uid, id = "t") => doc(bdd(uid), `traces/${id}`);
  await assertSucceeds(setDoc(t("lea"), trace("lea")));
  await assertSucceeds(getDoc(t()));
  await assertFails(setDoc(t(null, "n"), trace("x")));
  await assertFails(setDoc(t("bob", "n"), trace("lea")));
  await assertFails(setDoc(t("bob", "n"), trace("bob", { lieu: "x".repeat(81) })));
  await assertFails(setDoc(t("bob", "n"), circuit("bob")));
  await assertFails(setDoc(doc(bdd("bob"), "sorties/s/circuits/n"), trace("bob")));
  await assertFails(updateDoc(t("lea"), { nom: "Autre" }));
  await assertFails(updateDoc(t("bob"), { revetement: "d500" }));
  await assertSucceeds(updateDoc(t("lea"), { revetement: "d500" }));
  await assertFails(deleteDoc(t("bob")));
  await assertSucceeds(deleteDoc(t("lea")));
  await assertSucceeds(setDoc(t("lea"), trace("lea")));
  await assertSucceeds(deleteDoc(t("chef")));
});

test("commentaires : lus par tous, signés de leur auteur, jamais modifiés, supprimés par lui ou un organisateur", async () => {
  const cle = "0123456789abcdef";
  const m = (uid, id = "m", c = cle) => doc(bdd(uid), `commentaires/${c}/messages/${id}`);
  const avis = (uid, plus = {}) => ({ auteur: "Léa", texte: "Boueux", uid, creeLe: serverTimestamp(), ...plus });
  await assertSucceeds(setDoc(m("lea"), avis("lea")));
  await assertSucceeds(getDoc(m()));
  await assertFails(setDoc(m(null, "n"), avis("x")));
  await assertFails(setDoc(m("bob", "n"), avis("lea")));
  await assertFails(setDoc(m("bob", "n"), avis("bob", { texte: "" })));
  await assertFails(setDoc(m("bob", "n"), avis("bob", { texte: "x".repeat(1001) })));
  await assertFails(setDoc(m("bob", "n"), avis("bob", { lien: "x" })));
  await assertFails(setDoc(m("bob", "n", "autre"), avis("bob")));
  await assertFails(updateDoc(m("lea"), { texte: "Sec" }));
  await assertFails(deleteDoc(m("bob")));
  await assertSucceeds(deleteDoc(m("lea")));
  await assertSucceeds(setDoc(m("lea"), avis("lea")));
  await assertSucceeds(deleteDoc(m("chef")));
});
