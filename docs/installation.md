# Mettre le site en ligne

Comptez deux étapes : publier le site, puis brancher le stockage partagé. Tant que la seconde n'est pas faite, le site fonctionne en mode démonstration.

## 1. Publier avec GitHub Pages

1. Dans le dépôt, ouvrez **Settings → Pages**.
2. Sous **Build and deployment**, choisissez **Source : GitHub Actions**.
3. Ouvrez l'onglet **Actions**, puis **Publication**, et cliquez sur **Run workflow**.

Le site paraît à l'adresse `https://<votre-compte>.github.io/traces-de-trails/`. Ensuite, chaque modification de `main` le met à jour.

## 2. Brancher Firebase

Le forfait gratuit (Spark) suffit et ne demande pas de carte bancaire. N'activez pas Cloud Storage : le site n'en a pas besoin.

1. Sur <https://console.firebase.google.com>, créez un projet. Google Analytics est inutile.
2. **Authentication → Sign-in method** : activez **Anonymous** (pour les usagers) et **Email/Password** (pour vous).
3. **Authentication → Users → Add user** : créez votre compte organisateur. Copiez son **User UID**.
4. **Firestore Database → Create database** : édition Standard, une région européenne, mode **production**.
5. Onglet **Rules** de Firestore : remplacez tout par le contenu de [`firestore.rules`](../firestore.rules), puis **Publish**.
6. Onglet **Data** : créez la collection `admins`, avec un document dont l'**identifiant** est votre User UID. Aucun champ n'est nécessaire.
7. **Project settings → Your apps → Web** : enregistrez une application et copiez l'objet `firebaseConfig`.
8. Collez ces valeurs dans [`site/config.js`](../site/config.js), à la place de `firebase: null`.

Les valeurs de `firebaseConfig` sont faites pour être publiques. Votre mot de passe, lui, ne doit jamais figurer dans le dépôt.

Connectez-vous ensuite par le lien **Organisateur** du site et publiez votre première sortie.

## À savoir

- **Une voix par navigateur.** Les usagers n'ont pas de compte : quelqu'un qui change d'appareil ou efface ses données peut voter à nouveau. C'est adapté à un groupe qui se connaît, pas à un scrutin officiel.
- **Pas de validation préalable.** Une proposition est visible aussitôt. Vous pouvez la supprimer depuis la page de la sortie.
- **Bibliothèque ouverte à tous.** Chacun peut y ajouter des traces ; seuls leur auteur, depuis le même navigateur, et l'organisateur peuvent les supprimer. Une trace reprise pour une sortie y est copiée : la supprimer de la bibliothèque ne change pas la sortie.
- **Commentaires.** Chacun peut commenter un circuit, sans compte. Les commentaires suivent le tracé : ils sont communs à la bibliothèque et aux sorties, et restent si le circuit est supprimé puis réimporté. Leur auteur, depuis le même navigateur, et l'organisateur peuvent les supprimer.
- **Mise à jour des règles.** Quand `firestore.rules` change, publiez-le dans l'onglet **Rules** avant de mettre le site à jour (étape 2.5).
- **Traces allégées.** Une trace trop détaillée est réduite à 4 000 points au plus. Horaires et fréquence cardiaque sont retirés. La distance et le dénivelé sont calculés avant cette réduction.
- **Revêtement.** Le site affiche le revêtement exact d'OpenStreetMap quand il est saisi, sinon l'état du sol relevé dans OpenStreetMap ou le type de voie de la BD TOPO de l'IGN (France seulement). OpenStreetMap est interrogé par le service public Overpass de Private.coffee, parfois saturé : le site réessaie deux fois en cas de panne. Si le service refuse un visiteur, le site ne lui demande plus rien jusqu'à la fin du blocage, et seul l'IGN répond. Le site enregistre le résultat avec le circuit quand les deux sources ont répondu. L'enregistrement se fait quand l'auteur ou un organisateur ouvre la page de la sortie. Les adresses des services se changent dans `site/config.js`.
- **Éditeur de circuits.** Il suit les chemins de l'IGN, en France, ou ceux d'OpenStreetMap par Geoapify, partout. Geoapify demande une clé gratuite (`geoapify` dans `site/config.js`), à limiter à l'adresse du site dans votre compte ; sans clé, ce choix disparaît. Les altitudes et la recherche de lieux viennent aussi de l'IGN. Les services de l'IGN sont gratuits et sans clé ; l'IGN limite chaque visiteur à 5 demandes d'altitudes par seconde. Le circuit en cours reste dans le navigateur tant qu'il n'est pas enregistré.
- **Quota gratuit de Firestore** : 50 000 lectures et 20 000 écritures par jour, 1 Gio stocké.
