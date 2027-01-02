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

  // Éditeur de circuits. L'IGN (France, sans clé) suit les routes, chemins et sentiers de la BD TOPO,
  // donne les altitudes et cherche les lieux.
  itineraire: "https://data.geopf.fr/navigation/itineraire",
  altitudes: "https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json",
  lieux: "https://data.geopf.fr/geocodage/search",

  // Geoapify suit les sentiers OpenStreetMap, aussi hors de France (3000 crédits gratuits par jour, 2 par tronçon).
  // La clé est publique comme tout ce fichier : limitez-la à l'adresse du site dans votre compte Geoapify.
  // null retire ce choix de l'éditeur.
  geoapify: { url: "https://api.geoapify.com/v1/routing", cle: "6842af40f7684921b3b279541b29c822" },

  firebase: {
    apiKey: "AIzaSyBLYM1owVD4yeZ1TP8v1GFYztFfcGMk-f8",
    authDomain: "tracesdetrails.firebaseapp.com",
    projectId: "tracesdetrails",
    appId: "1:651019114539:web:aa888e6ecf8c466eb5b26e",
  },
};
