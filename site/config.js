// Réglages du site.
//
// Tant que « firebase » vaut null, le site tourne en mode démonstration :
// les votes et les propositions restent dans le navigateur de chaque visiteur.
//
// Pour passer en mode partagé, suivez docs/installation.md puis collez ici la
// configuration donnée par la console Firebase. Ces valeurs ne sont pas des
// secrets : ce sont les règles de firestore.rules qui protègent les données.
export const config = {
  firebase: null,
  // firebase: {
  //   apiKey: "…",
  //   authDomain: "….firebaseapp.com",
  //   projectId: "…",
  //   appId: "…",
  // },
};
