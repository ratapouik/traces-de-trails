// Stockage partagé : Firestore pour les données, connexion anonyme pour les usagers.
import { initializeApp } from "../vendor/firebase/firebase-app.js";
import {
  connectAuthEmulator, getAuth, onAuthStateChanged, signInAnonymously,
  signInWithEmailAndPassword, signOut,
} from "../vendor/firebase/firebase-auth.js";
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getCount, getDoc, getDocs,
  getFirestore, serverTimestamp, setDoc, Timestamp, updateDoc, writeBatch,
} from "../vendor/firebase/firebase-firestore-lite.js";

const MESSAGES = {
  "permission-denied": "Action refusée : le vote est peut-être clos, ce compte n'a pas les droits, ou les règles Firebase ne sont pas à jour.",
  "resource-exhausted": "Le quota gratuit du jour est atteint. Réessayez demain.",
  unavailable: "Connexion impossible. Vérifiez votre réseau puis réessayez.",
  "auth/network-request-failed": "Connexion impossible. Vérifiez votre réseau puis réessayez.",
  "auth/invalid-credential": "Adresse ou mot de passe incorrect.",
  "auth/wrong-password": "Adresse ou mot de passe incorrect.",
  "auth/user-not-found": "Adresse ou mot de passe incorrect.",
  "auth/invalid-email": "Cette adresse e-mail n'est pas valide.",
  "auth/too-many-requests": "Trop d'essais. Patientez quelques minutes.",
  "auth/admin-restricted-operation": "La connexion anonyme n'est pas activée dans Firebase.",
  "auth/operation-not-allowed": "Ce mode de connexion n'est pas activé dans Firebase.",
};

const traduire = (fn) => async (...args) => {
  try {
    return await fn(...args);
  } catch (e) {
    console.error(e);
    throw new Error(MESSAGES[e.code] ?? "Une erreur est survenue. Réessayez dans un instant.");
  }
};

export async function creerStockage(config) {
  const app = initializeApp(config.firebase);
  const auth = getAuth(app);
  const bdd = getFirestore(app);
  if (config.emulateurs) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(bdd, "127.0.0.1", 8180);
  }

  let organisateur = false;
  await new Promise((ok) => {
    const stop = onAuthStateChanged(auth, () => (stop(), ok()));
  });

  async function verifierOrganisateur() {
    const u = auth.currentUser;
    organisateur = Boolean(u && !u.isAnonymous) && (await getDoc(doc(bdd, "admins", u.uid))).exists();
  }
  // Une panne réseau ici ne doit pas empêcher de consulter le calendrier.
  await verifierOrganisateur().catch(console.error);

  const identifier = async () =>
    (auth.currentUser ?? (await signInAnonymously(auth)).user).uid;
  const refSortie = (id) => doc(bdd, "sorties", id);
  const refSous = (id, type) => collection(bdd, "sorties", id, type);
  const lireSortie = (d) => ({ ...d.data(), id: d.id, finVote: d.data().finVote.toMillis() });
  const ecrireSortie = (s) => ({ ...s, finVote: Timestamp.fromMillis(s.finVote) });
  const lireDate = (d) => ({ ...d.data(), id: d.id, creeLe: d.data().creeLe.toMillis() });
  const refMessages = (cle) => collection(bdd, "commentaires", cle, "messages");
  const nouveauCircuit = (c, uid, origine) => ({ ...c, uid, origine, creeLe: serverTimestamp() });

  const api = {
    async listerSorties() {
      return (await getDocs(collection(bdd, "sorties"))).docs.map(lireSortie);
    },
    async compter(id) {
      const [c, v] = await Promise.all(
        ["circuits", "votes"].map(async (t) => (await getCount(refSous(id, t))).data().count),
      );
      return { circuits: c, votes: v };
    },
    async lireSortie(id) {
      const [s, c, v] = await Promise.all([
        getDoc(refSortie(id)), getDocs(refSous(id, "circuits")), getDocs(refSous(id, "votes")),
      ]);
      if (!s.exists()) return null;
      return {
        sortie: lireSortie(s),
        circuits: c.docs
          .map(lireDate)
          .sort((a, b) => a.creeLe - b.creeLe || a.id.localeCompare(b.id)),
        votes: v.docs.map((d) => ({ uid: d.id, circuit: d.data().circuit })),
      };
    },
    async voter(id, circuit) {
      await setDoc(doc(refSous(id, "votes"), await identifier()), { circuit });
    },
    async retirerVote(id) {
      await deleteDoc(doc(refSous(id, "votes"), await identifier()));
    },
    async proposer(id, circuit, origine) {
      const uid = await identifier();
      await setDoc(doc(refSous(id, "circuits")), nouveauCircuit(circuit, uid, origine));
    },
    async enregistrerRevetement(id, circuit, revetement) {
      await updateDoc(doc(refSous(id, "circuits"), circuit), { revetement });
    },
    async supprimerCircuit(id, circuit) {
      await deleteDoc(doc(refSous(id, "circuits"), circuit));
    },
    async creerSortie(sortie, circuits) {
      const ref = doc(collection(bdd, "sorties"));
      const lot = writeBatch(bdd);
      lot.set(ref, ecrireSortie(sortie));
      for (const c of circuits) {
        lot.set(doc(refSous(ref.id, "circuits")), nouveauCircuit(c, auth.currentUser.uid, "organisateur"));
      }
      await lot.commit();
      return ref.id;
    },
    async modifierSortie(id, champs) {
      const c = { ...champs };
      if (c.finVote) c.finVote = Timestamp.fromMillis(c.finVote);
      await updateDoc(refSortie(id), c);
    },
    async supprimerSortie(id) {
      const sous = await Promise.all(["votes", "circuits"].map((t) => getDocs(refSous(id, t))));
      const refs = [...sous.flatMap((s) => s.docs.map((d) => d.ref)), refSortie(id)];
      for (let i = 0; i < refs.length; i += 400) {
        const lot = writeBatch(bdd);
        refs.slice(i, i + 400).forEach((r) => lot.delete(r));
        await lot.commit();
      }
    },
    async listerTraces() {
      return (await getDocs(collection(bdd, "traces"))).docs.map(lireDate);
    },
    async ajouterTraces(traces) {
      const uid = await identifier();
      const lot = writeBatch(bdd);
      for (const t of traces) lot.set(doc(collection(bdd, "traces")), { ...t, uid, creeLe: serverTimestamp() });
      await lot.commit();
    },
    async garderRevetementTrace(id, revetement) {
      await updateDoc(doc(bdd, "traces", id), { revetement });
    },
    async supprimerTrace(id) {
      await deleteDoc(doc(bdd, "traces", id));
    },
    async compterCommentaires(cle) {
      return (await getCount(refMessages(cle))).data().count;
    },
    async listerCommentaires(cle) {
      return (await getDocs(refMessages(cle))).docs.map(lireDate).sort((a, b) => a.creeLe - b.creeLe);
    },
    async commenter(cle, message) {
      const uid = await identifier();
      await setDoc(doc(refMessages(cle)), { ...message, uid, creeLe: serverTimestamp() });
    },
    async supprimerCommentaire(cle, id) {
      await deleteDoc(doc(refMessages(cle), id));
    },
    async connexion(email, motDePasse) {
      await signInWithEmailAndPassword(auth, email, motDePasse);
      await verifierOrganisateur();
    },
    async deconnexion() {
      await signOut(auth);
      organisateur = false;
    },
  };
  for (const k of Object.keys(api)) api[k] = traduire(api[k]);

  return {
    ...api,
    demo: false,
    get uid() { return auth.currentUser?.uid ?? null; },
    get organisateur() { return organisateur; },
    get compte() {
      const u = auth.currentUser;
      return u && !u.isAnonymous ? u.email : null;
    },
  };
}
