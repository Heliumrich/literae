# Recalculer la sélection des œuvres

La vue « Sélection » trie sur `artworks.sort` dans l’ordre croissant. Le script classe d’abord les œuvres publiées qui disposent d’une clé Deep Zoom valide, comme le catalogue du site. Les fiches hors catalogue prennent les derniers rangs dans leur ordre relatif. La vue « Nouveautés » suit la date de création.

Les artistes choisis sont regroupés par école, période ou mouvement dans [art-selection-groups.mjs](../scripts/art-selection-groups.mjs). Chaque tour passe par les artistes de tête, par les autres artistes sélectionnés, puis par les artistes restants, regroupés selon leurs tags ou leurs dates. Le premier tour prend jusqu’à deux œuvres par artiste choisi, ce qui place les 19 artistes de tête sur la première page avec le catalogue actuel. Les tours suivants en prennent jusqu’à quatre. Les artistes restants passent avec une œuvre par tour. Une fois les autres fonds épuisés, un artiste plus représenté peut occuper plusieurs pages de suite.

Pour chaque artiste, le script reprend l’ordre manuel existant. Les œuvres sans rang suivent, de la plus ancienne à la plus récente selon leur date de création dans Directus. Un nouveau calcul peut déplacer les œuvres entre artistes. Pour ajuster quelques positions après le calcul, utiliser le glisser-déposer dans le tableau de la collection Directus, avec son tri manuel. Le champ entier `sort` est déjà le champ de tri de la collection. Directus décale les rangs de la plage parcourue lors du déplacement, donc des rangs espacés ne réduisent pas ces mises à jour. [Guide Directus sur le tri](https://directus.io/docs/guides/data-model/collections#sorting) · [Implémentation du déplacement](https://github.com/directus/directus/blob/main/api/src/services/utils.ts)

## Exécution

Après chaque lot d’ajouts à la galerie, générer et appliquer un nouveau plan avant la reconstruction du site. Les nouvelles fiches intègrent ainsi les tours de leurs artistes dans la vue « Sélection ».

Pour choisir les œuvres d’ouverture d’un artiste sélectionné, modifier [art-selection-first-round.mjs](../scripts/art-selection-first-round.mjs). Sous le slug de l’artiste, indiquer jusqu’à deux slugs d’œuvres dans l’ordre voulu, puis générer un nouvel aperçu. Le slug d’une œuvre est le dernier segment de son URL publique. Après le calcul des tours, le script échange les places entre les œuvres du même artiste. Une fiche introuvable ou hors catalogue bloque le calcul du plan.

Depuis la racine du dépôt, avec la version de Node.js indiquée dans `.nvmrc`. Injecter `DIRECTUS_TOKEN` via les secrets ou l’environnement de la session. Le compte doit pouvoir lire toutes les œuvres et leurs artistes, y compris les œuvres hors catalogue. L’application et la restauration exigent aussi le droit de modifier `artworks.sort`. L’URL par défaut est `https://api.literae.ch`. En environnement cloud avec un proxy HTTP(S), activer sa prise en charge dans Node.js avec `NODE_USE_ENV_PROXY=1`.

```bash
node scripts/rank-artworks.mjs --plan /chemin/local/selection.json
node scripts/rank-artworks.mjs --apply /chemin/local/selection.json
```

Le plan affiche la première page et conserve la liste complète des œuvres et des rangs avant et après. Utiliser un nouveau fichier pour chaque calcul et garder le JSON hors du dépôt. Pendant l’application, éviter les modifications concurrentes dans Directus. Le script vérifie l’inventaire et les rangs juste avant l’envoi, transmet seulement les rangs modifiés dans un lot Directus, puis relit les rangs pour confirmer le résultat. Si l’inventaire ou l’ordre a changé depuis l’aperçu, générer un nouveau plan. Après un délai d’attente ou une réponse perdue, relancer la même commande pour contrôler le résultat.

Pour annuler un lot, tant que l’inventaire et les rangs correspondent encore au résultat de ce lot, utiliser le même plan.

```bash
node scripts/rank-artworks.mjs --restore /chemin/local/selection.json
```

Reconstruire et redéployer le site après une mise à jour ou une restauration. Le site intègre les rangs au build.
