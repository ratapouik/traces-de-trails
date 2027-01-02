# Traces de trails

Un calendrier de sorties trail. L'organisateur propose des dates et des circuits GPX ; les usagers comparent les tracés sur la carte, votent, ou importent leur propre trace. Une bibliothèque garde des traces hors du calendrier, à reprendre pour une sortie. Un éditeur dessine des circuits complets en suivant les chemins existants.

Le site est statique, sans étape de compilation, et publié par GitHub Pages. Les votes et les circuits sont stockés dans Firebase. Sans configuration Firebase, il tourne en mode démonstration.

**Mise en ligne :** [docs/installation.md](docs/installation.md)

## Développement

```sh
npm install
npm start              # http://localhost:8080
npm test               # lecture des GPX
npm run test:regles    # règles de sécurité Firestore (Java 21 ou plus)
```

| Fichier | Rôle |
| --- | --- |
| `site/config.js` | réglages, dont Firebase |
| `site/js/app.js` | pages et navigation |
| `site/js/bibliotheque.js` | bibliothèque de traces |
| `site/js/commentaires.js` | commentaires sur les circuits |
| `site/js/creation.js` | éditeur de circuits : carte, outils, enregistrement |
| `site/js/itineraire.js` | points de passage, tronçons, annulation, calcul du circuit |
| `site/js/aimant.js` | services qui suivent les chemins, altitudes, recherche de lieux |
| `site/js/filtres.js` | recherche et tri de la bibliothèque |
| `site/js/commun.js` | aides partagées entre les pages |
| `site/js/circuits.js` | carte, profil, chiffres |
| `site/js/gpx.js` | lecture, mesure et compression des traces |
| `site/js/apercu.js` | fenêtre « Pentes et revêtement » |
| `site/js/pentes.js` | sections et pentes moyennes |
| `site/js/revetement.js` | revêtement d'après OpenStreetMap et l'IGN |
| `site/js/stockage-*.js` | Firebase, ou démonstration locale |
| `firestore.rules` | qui peut lire et écrire quoi |

Bibliothèques incluses dans `site/vendor` : Leaflet, Firebase et la police Barlow. Fonds de carte : OpenStreetMap, OpenTopoMap et IGN.
