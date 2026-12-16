# Architecture statique

Literae privilégie la génération statique. Directus fournit les métadonnées au build et sert les EPUB à la consultation. La galerie reçoit ses aperçus et ses tuiles depuis un relais séparé vers un bucket privé. Voir [Galerie Deep Zoom](ART-DEEP-ZOOM.md).

## Frontière d’exécution

| Élément | Moment d’exécution | Sortie |
|---|---|---|
| Pages Astro | Build | HTML statique |
| Œuvres, personnalités, prières, musique et ouvrages Directus | Build | HTML et JSON statiques |
| Filtres, thème et visionneuse | Navigateur | JavaScript natif |
| Lecteur des ouvrages | Navigateur | TypeScript natif + EPUB.js, sur les fiches uniquement |
| Comparateur | Navigateur | Îlot Svelte |
| Frise chronologique | Navigateur | Îlot Svelte + three.js, sur `/frise` uniquement |
| Requête de versets et navigation | Serveur | `/api/bible/verses` |

La liste des traductions est lue dans SQLite pendant le build, enrichie par `src/lib/bible-translations.ts`, puis sérialisée dans les propriétés de l’îlot. L’analyse des références bibliques se fait directement dans le navigateur. Une seule route ouvre donc la base serveur `bible.db` à l’exécution. Le mode [PWA hors ligne](PWA.md) propose séparément une copie statique versionnée de cette base, interrogée par SQLite WebAssembly dans un worker du navigateur. Les requêtes SQL et la navigation sont partagées avec la route Node dans `bible-query.ts`. Cette même route accepte aussi les paramètres PWA de vérification et de transfert ; `releases-route.ts` et `releases-server.ts` isolent ce relais GitHub côté Node. Le téléphone ne télécharge pas directement depuis GitHub.

L’ordre des livres, leurs noms français, leur Testament et la longueur des chapitres sont également extraits au build. Ce petit index, sans texte biblique, alimente le sélecteur de livres et chapitres sans appel réseau et permet au comparateur de calculer les passages précédent et suivant si l’API déployée ne renvoie pas encore le champ `navigation`. Les destinations renvoyées par l’API restent prioritaires lorsqu’elles sont présentes.

## Mise à jour des contenus

La bibliothèque conserve ses notices statiques : `books-server.ts` lit les ouvrages non archivés, leur auteur publié et les métadonnées de leurs éditions. Le build ne télécharge aucun EPUB. Le lecteur charge uniquement le fichier sélectionné, directement depuis les assets publics Directus, avec CORS et sans authentification. Les URL d’EPUB comprennent un paramètre de révision de leurs métadonnées. `books.ts` partage le rendu échappé des cartes entre Astro et les filtres natifs. Le lecteur et ses réglages sont isolés dans `src/lib/reader/`, sans second framework ni nouvel îlot hydraté. Chaque UUID complet de fichier possède son propre signet CFI dans le stockage local ; les changements de traduction ne transposent jamais la progression. Le dernier fichier choisi est mémorisé par livre, séparément des signets. L’ancien signet par livre est récupéré uniquement pour son fichier d’origine. Les polices optionnelles sont placées dans `public/reader-fonts/`, hors du précache du comparateur, et injectées dans les cadres EPUB seulement à la sélection.

La musique conserve la même frontière : `music-server.ts` lit les artistes publiés et les albums avec leurs participations via `albums.artists`. Les relations sont croisées avec les artistes publiés, sans exposer les brouillons. Les descriptions Markdown sont rendues au build avec `micromark` (HTML brut et protocoles dangereux désactivés). `music-client.ts` filtre uniquement les catalogues JSON statiques et partage le rendu des cartes avec le pré-rendu. Les liens YouTube, Spotify et sites officiels sont des liens externes HTTP(S), sans SDK de lecture.

Les listes et les fiches issues de Directus sont figées à chaque build. Après une modification du CMS, un nouveau `npm run build` publie le nouvel état. Les images de la galerie utilisent les URL de même origine sous `/art-media/`. Les autres assets conservent leurs URL Directus.

En cas d’indisponibilité temporaire de Directus, le build conserve les fallbacks prévus pour les pages principales, mais il est préférable de contrôler le nombre de pages générées avant déploiement.

## Frise chronologique

`/frise` est une application plein écran : un seul îlot Svelte (`src/components/timeline/`) affiche la barre d’outils et l’aide, ouvre les œuvres dans la visionneuse de la galerie (dans l’ordre des tuiles de la frise) et confie le dessin à `src/lib/timeline/`. Chaque carte porte le titre de l’œuvre et son artiste. Les données viennent de `/frise.json`, prérendu au build à partir du catalogue Directus déjà lu pour la galerie : titre, artiste, date, mouvements résolus et clé des vignettes `/art-media/…/thumb.webp`. Aucune requête Directus n’a lieu à la consultation, hormis les portraits d’artistes.

| Module | Rôle |
|---|---|
| `dates.ts` | Lit les dates libres des œuvres (« Vers 1450 », « entre 1440 et 1450 », « fin du XVᵉ siècle »…) en intervalle d’années, et estime la vie d’un artiste sans dates à partir de ses œuvres. |
| `movements.ts` | Vocabulaire des périodes, des mouvements et de leurs familles de couleurs ; résolution des étiquettes Directus, voir [les étiquettes de la frise](CONTENT-TAGS.md#étiquettes-de-la-frise). |
| `catalogue.ts` | Construit les œuvres et les artistes de la frise (héritage du mouvement de l’artiste, œuvres d’atelier). |
| `layout.ts` | Géométrie pure : piles, tailles de cartes, couloirs, fisheye, trajectoires de caméra. Testée sans navigateur. |
| `renderer.ts` | Couche WebGL three.js : une seule géométrie instanciée de rectangles arrondis, vue par une caméra perspective fixe. |
| `textures.ts` | Atlas des vignettes chargées à la demande, au plus six à la fois. |
| `engine.ts` | Caméra, gestes, piles, couloirs des artistes, vue des mouvements, bandeaux et minicarte. Ne dessine que pendant un mouvement. |

La page n’a pas de pied de page et occupe la hauteur de la fenêtre sous l’en-tête. Les chunks propres à la frise (three.js compris) sont exclus du précache du comparateur hors ligne.

## Garde-fou

`npm run check:static` vérifie automatiquement :

- `output: "static"` dans la configuration Astro ;
- un seul fichier avec `prerender = false` ;
- deux composants hydratés seulement, chacun sur sa page : le comparateur et la frise ;
- le pré-rendu explicite des catalogues JSON.
