// Réglages du site.
//
// Tant que « firebase » vaut null, le site tourne en mode démonstration :
// les votes et les propositions restent dans le navigateur de chaque visiteur.
//
// Pour passer en mode partagé, suivez docs/installation.md puis collez ici la
// configuration donnée par la console Firebase. Ces valeurs ne sont pas des
// secrets : ce sont les règles de firestore.rules qui protègent les données.
export const config = {
  // Service de l'IGN qui fournit le type de voie (BD TOPO), en France, sans clé.
  ign: "https://data.geopf.fr/wfs/ows",

  // Service Overpass qui fournit les revêtements OpenStreetMap. Celui-ci accepte tous les projets ;
  // prévenez-le si le site devient très fréquenté (https://overpass.private.coffee).
  overpass: "https://overpass.private.coffee/api/interpreter",

  firebase: null,
  // firebase: {
  //   apiKey: "…",
  //   authDomain: "….firebaseapp.com",
  //   projectId: "…",
  //   appId: "…",
  // },
};
