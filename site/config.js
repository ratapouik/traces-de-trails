// Réglages du site.
//
// « firebase » contient la configuration donnée par la console Firebase. Ces
// valeurs ne sont pas des secrets : ce sont les règles de firestore.rules qui
// protègent les données. Remplacez-la par null pour revenir au mode
// démonstration, où tout reste dans le navigateur de chaque visiteur.
export const config = {
  // Service de l'IGN qui fournit le type de voie (BD TOPO), en France, sans clé.
  ign: "https://data.geopf.fr/wfs/ows",

  // Service Overpass qui fournit les revêtements OpenStreetMap. Celui-ci accepte tous les projets ;
  // prévenez-le si le site devient très fréquenté (https://overpass.private.coffee).
  overpass: "https://overpass.private.coffee/api/interpreter",

  firebase: {
    apiKey: "AIzaSyBLYM1owVD4yeZ1TP8v1GFYztFfcGMk-f8",
    authDomain: "tracesdetrails.firebaseapp.com",
    projectId: "tracesdetrails",
    appId: "1:651019114539:web:aa888e6ecf8c466eb5b26e",
  },
};
