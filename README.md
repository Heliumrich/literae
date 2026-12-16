# Literae

> *Tolle, lege – prends et lis.*

Literae est un atelier catholique francophone pour lire la Sainte Écriture, contempler l’art chrétien et prier avec les mots de l’Église.

- Site principal : [literae.ch](https://literae.ch)
- Galerie : [art.literae.ch](https://art.literae.ch)
- Données éditoriales : [api.literae.ch](https://api.literae.ch)
- Source de la base biblique : [French-Bibles](https://github.com/Heliumrich/French-Bibles)

## Ce que contient le projet

- un comparateur de traductions bibliques, présenté comme un pupitre en pages vis-à-vis ;
- une galerie d’œuvres chrétiennes reliées à leurs artistes et aux figures représentées ;
- une frise chronologique interactive des œuvres, des artistes et des mouvements artistiques ;
- un mémento de prières françaises et latines ;
- une collection musicale d’albums et d’artistes, avec leurs présentations, contributions et liens d’écoute ;
- une bibliothèque d’ouvrages EPUB avec lecteur, traductions et reprise de lecture locale ;
- deux thèmes de lecture : Parchemin et Nuit ;
- un espace réservé pour le calendrier liturgique.

## Architecture

Le site est conçu pour être statique partout où cela est possible.

| Partie | Exécution | Technologie |
|---|---|---|
| Pages, œuvres, personnalités, prières, musique et bibliothèque | Générées au build | Astro |
| Catalogues de filtrage | JSON statique généré au build | Astro + JavaScript natif |
| Thème, filtres et visionneuse | Dans le navigateur, sans framework | TypeScript |
| Lecteur EPUB | Chargé sur les fiches de livres | TypeScript natif + EPUB.js |
| Comparateur biblique | Îlot hydraté | Svelte |
| Frise chronologique de la galerie | Îlot chargé sur sa seule page | Svelte + three.js (WebGL) |
| Lecture des versets et navigation | Unique route serveur | Node.js + SQLite |

Les métadonnées éditoriales de Directus sont lues pendant `npm run build`. Une modification de notice devient donc publique au prochain build, sans requête de métadonnées lors de la consultation des pages. Directus sert les EPUB et leurs couvertures. Un relais distinct sert les aperçus et les tuiles de la galerie.

La page du comparateur est elle aussi prérendue. La liste des traductions et l’index des livres et chapitres sont extraits de SQLite au build et transmis à l’îlot Svelte. Le sélecteur de passage présente les livres par Testament, puis leurs chapitres, sans requête avant le choix du chapitre à lire. Seul `/api/bible/verses` ouvre `bible.db` à l’exécution.

Le script `npm run check:static` protège cette frontière : il échoue si une seconde route devient dynamique, si un îlot non déclaré est hydraté ou si un catalogue JSON cesse d’être prérendu. Le détail est documenté dans [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Prérequis

- Node.js `22.23.4` ou plus récent (validation sous `26.13.0`, version indiquée dans `.nvmrc`) ;
- npm et Git ;
- un accès à GitHub pour synchroniser automatiquement la base [French-Bibles](https://github.com/Heliumrich/French-Bibles) au build.

## Installation locale

```bash
git clone https://github.com/Heliumrich/Literae.git
cd Literae
npm ci
cp .env.example .env
npm run bible:sync
npm run dev
```

Le site est ensuite disponible sur l’adresse indiquée par Astro, généralement `http://localhost:4321`.

En développement, les liens entre le site principal et la galerie restent locaux. Pour tester un build de production sur un seul domaine, adaptez `PUBLIC_MAIN_SITE_URL` et `PUBLIC_ART_SITE_URL` dans `.env` avant le build.

## Commandes

| Commande | Usage |
|---|---|
| `npm run dev` | Serveur de développement |
| `npm run check` | TypeScript strict et contrôle de la frontière statique |
| `npm run check:static` | Contrôle architectural seul |
| `npm run build` | Synchronisation de French-Bibles, puis génération du site et du serveur minimal |
| `npm run bible:sync` | Préparation de la dernière base sans reconstruire le site |
| `npm run preview` | Prévisualisation du résultat de build |
| `npm start` | Démarrage de `dist/server/entry.mjs` |

## Variables d’environnement

Toutes les variables sont facultatives avec les accès publics actuels. Un jeton Directus ne devient nécessaire au build que si une collection cesse d’être lisible par le rôle public.

| Variable | Valeur par défaut | Description |
|---|---|---|
| `DIRECTUS_URL` | `https://api.literae.ch` | URL publique de Directus |
| `DIRECTUS_TOKEN` | – | Jeton de lecture facultatif du CMS au build ; jamais transmis au lecteur |
| `PUBLIC_MAIN_SITE_URL` | `https://literae.ch` | Origine publique du site principal |
| `PUBLIC_ART_SITE_URL` | `https://art.literae.ch` | Origine publique de la galerie |

Ne commitez jamais de fichier `.env` ni de jeton Directus.

## Données Directus

Les collections actuellement consommées sont :

- `artworks` pour les œuvres, leurs titres, datations, notices et relations, avec `deep_zoom_key` pour l’image tuilée ;
- `artists` pour les artistes, saints, souverains et écrivains ;
  les noms affichés sont normalisés au build par `withPersonTitles` (`people.ts`) : le type `saint` ajoute le titre sans modifier la fiche ni le slug. Toute requête de nom lié doit aussi sélectionner son champ `type` (par exemple `author.type` ou `depicted.artists_id.type`). Les biographies des fiches sont repliées par défaut ;
- `prayers` pour les titres, textes français et latins, descriptions et étiquettes.
- `albums` et `musical_artists` pour la collection musicale ; la relation `albums.artists` expose les participations et leurs `roles`.
- `books` pour les ouvrages, avec leur auteur (`artists`) et leurs éditions de lecture et de téléchargement (`ebook_files` et `ebook_download_files`). Cette collection utilise `archived`, sans champ `status`.

Les fiches musicales affichent les descriptions Markdown, les tags et les liens externes renseignés dans le CMS. Les types généraux des artistes sont distincts de leurs rôles sur chaque album. Seuls les albums et artistes `published` sont exposés, y compris dans les relations. Les filtres (recherche, tags, types et artiste associé) utilisent `/musique/albums.json` et `/musique/artistes.json`, générés au build. Aucun lecteur embarqué ou import de pistes n’est utilisé.

Pour les collections avec un statut, seuls les éléments `published` sont intégrés ; les ouvrages utilisent le champ `archived` et seuls les livres non archivés sont inclus. Les collections sont lues par pages de 100 éléments afin d’accompagner leur croissance. Les requêtes identiques sont mutualisées pendant le build.

Les œuvres liées à une pyramide Deep Zoom utilisent des vignettes WebP et la visionneuse OpenSeadragon. Les images transitent par `/art-media/` depuis un bucket S3 privé. Suivre le [skill d’import](.agents/skills/import-gallery/SKILL.md) pour ajouter ou remplacer une image. Le champ Directus, le relais et le cache VPS sont décrits dans [Galerie Deep Zoom](docs/ART-DEEP-ZOOM.md).

Le catalogue des œuvres propose deux vues statiques : `/oeuvres/selection` (champ entier Directus `artworks.sort` croissant, œuvres non classées à la suite) et `/oeuvres/nouveautes` (date d’ajout décroissante). `/oeuvres` utilise la sélection par défaut. Un changement de tri conserve recherche et tags, et revient à la première page. Le même tri est appliqué au build et aux résultats filtrés avant pagination. Toutes ces variantes ont `/oeuvres` comme canonique ; seul ce dernier figure dans le sitemap. Les vignettes présentent l’œuvre entière dans un cadre carré.

Le [guide de la sélection](docs/ART-SELECTION.md) décrit les groupes d’artistes, le recalcul des rangs dans Directus et leur restauration.

`ArtSelection.astro` partage les œuvres choisies qui disposent d’une pyramide entre l’accueil principal et l’accueil d’art. Le lien « Voir notre sélection » ouvre le catalogue dans l’ordre manuel. Un changement d’ordre dans Directus nécessite un rebuild, comme les autres contenus du CMS.

La visionneuse propose les boutons de zoom, la molette, le pincement tactile et le déplacement par glissement. À tout niveau de zoom, l’image se déplace par pas d’un pixel du canvas et les tuiles se déplacent ensemble. À 100 %, chaque pixel de l’image correspond à un pixel du canvas. Les listes utilisent deux bandeaux suivant le thème. La fiche d’une œuvre conserve des commandes flottantes et toute la surface pour l’image.

Les collections d’œuvres sur les fiches des artistes sont paginées par 20, avec des pages statiques `/personnalites/{slug}/page/{numero}`. La navigation fonctionne sans JavaScript et la visionneuse conserve l’ensemble de la collection, dont les seules métadonnées sont intégrées à la page.

La visionneuse du catalogue et des collections d’une personnalité précharge l’aperçu suivant. Depuis une fiche d’œuvre, elle utilise une vue épurée, sans légende ni navigation. Le bouton **Épique**, réservé aux œuvres attribuées à Gustave Doré, applique une courbe en S côté navigateur. Le lien Dezoomify permet de recomposer les tuiles sur l’appareil du visiteur.

## Bibliothèque

Le catalogue `/scriptorium/bibliotheque` propose la recherche, les vues grille/liste, le tri par titre, auteur ou étiquettes et les mêmes filtres par tags que la galerie. L’accueil présente les quatre derniers ajouts et les personnalités présentent leurs ouvrages après leurs collections d’art.

Les versions web sont reliées par `ebook_files` et les téléchargements pour liseuses par `ebook_download_files`, dans le même ordre. Les correspondances sont vérifiées au build pour éviter de mélanger les traductions. Les dossiers Directus `books/ebooks`, `books/dl_ebooks` et `books/images` distinguent ces fichiers.

Les notices des livres non archivés sont générées au build. Leur URL utilise le champ `books.slug` dans Directus (`augustin-confessions`). Il doit être unique et peut rester identique si le titre change. La progression de lecture dépend de l’identifiant du fichier EPUB.

Le navigateur charge directement l’EPUB de lecture sélectionné depuis `/assets/<UUID>` sur Directus, en accès public et sans cookie ni jeton. Aucun EPUB n’est téléchargé ou copié pendant le build. Un paramètre de révision issu des métadonnées du fichier renouvelle le cache HTTP si l’asset est modifié. Le CMS doit autoriser l’origine exacte du site dans son CORS (`https://literae.ch` en production, avec `Vary: Origin`). En développement local, autorisez aussi l’origine locale utilisée. Les libellés utilisent le contenu entre parenthèses du titre du fichier dans Directus (ou du nom de téléchargement si le titre manque). Sans parenthèses, le nom complet sans extension est affiché.

Le lecteur EPUB.js utilise le défilement continu et le sommaire de l’ouvrage. Le sommaire utilise un panneau hiérarchique : le titre ouvre directement le passage et une flèche distincte déplie les enfants. Les branches ouvertes sont conservées en mémoire par édition pendant la visite de la page, sans stockage persistant. Les XHTML voisin précédent et suivant sont préchargés ; les vues éloignées sont libérées par le gestionnaire continu. Les scripts contenus dans les EPUB restent désactivés. La police du corps, la taille, les marges, la justification et le fond sont réglables. « Orthographe modernisée », activée par défaut sous la césure, remplace les s longs (`ſ`) par `s` à l’affichage ; la désactivation restitue le texte d’origine, sans modifier les fichiers ni les offsets CFI. Le fond automatique suit le thème du site ; Blanc, Crème, Nuit et Noir OLED fixent aussi une couleur de texte lisible. Les titres conservent leur police. Literata, Lora, Libre Baskerville et OpenDyslexic sont auto-hébergées en WOFF2, en romain et en italique, sous licence OFL. Le lecteur charge leurs fichiers à la sélection.

Les réglages et la progression restent dans le `localStorage` du navigateur. Chaque fichier EPUB a son propre signet CFI, identifié par l’UUID Directus complet (36 caractères, sans troncature ni dépendance au nom du fichier ou à l’URL). Une traduction jamais ouverte commence au début ; revenir sur une traduction reprend uniquement son propre signet. Le dernier choix d’édition est mémorisé séparément pour chaque livre. L’ancien signet commun est récupéré uniquement pour le fichier auquel il appartenait. Aucun compte ni synchronisation entre appareils n’est utilisé. Le lecteur signale si le navigateur refuse la sauvegarde. La bibliothèque n’est pas incluse dans le mode hors ligne de la PWA du comparateur.

`books-server.ts` lit les métadonnées du CMS pour les pages statiques ; `books-client.ts` gère le catalogue ; `src/lib/reader/` et `EpubReader.astro` isolent la lecture. Validation : `npm run test:server` et `npm run test:pwa` (avec un navigateur Playwright installé). Les tests du vrai EPUB servent le build local sous l’origine de production et téléchargent réellement l’asset public Directus : le navigateur vérifie le CORS et les tests contrôlent l’absence d’authentification. Deux petits EPUB de test vérifient séparément l’indépendance des signets entre traductions.

La préparation des pages de couverture et leur dimensionnement sont documentés dans [Couvertures EPUB](docs/EPUB-COVERS.md). Le lecteur préserve leurs styles et leur donne une hauteur égale à sa zone de lecture.

Pour préparer et publier les deux éditions d’un ouvrage ou d’une Bible, suivre le [skill EPUB](.agents/skills/prepare-epub/SKILL.md).

Les [notes en surimpression](docs/EPUB-NOTES.md) sont disponibles pour tous les ouvrages préparés, avec appels en exposant et préchargement limité à la partie courante et ses voisines. Les espaces avant `: ; ? !` sont insécables dans les versions web et pour liseuses.

## Comparateur sur smartphone et hors ligne

Le comparateur est une PWA installable : invitation native sur Android lorsque le navigateur le permet, instructions Safari sur iPhone/iPad. Le panneau **Emporter le comparateur** permet de télécharger toutes les traductions (environ 51 Mo pour la version 2.1.1), suivre le transfert et supprimer la copie locale. Après téléchargement, le lecteur fonctionne sans connexion, y compris pour des passages jamais consultés.

Le seul panneau **Emporter le comparateur** regroupe le téléchargement puis l’installation. Le téléchargement fonctionne aussi directement dans l’application installée ; aucune étape préalable dans le navigateur n’est obligatoire.

La PWA vérifie les releases de [French-Bibles](https://github.com/Heliumrich/French-Bibles) à l’ouverture et propose les mises à jour avec leur taille, sans téléchargement automatique. Les transferts GitHub passent par le VPS via l’API existante, pour éviter les erreurs de téléchargement inter-domaines. L’interface et ses polices se mettent à jour séparément de la Bible. Le navigateur classique conserve sa navigation et utilise le serveur tant qu’il est accessible. Après téléchargement de la Bible, il utilise sa copie locale hors ligne, sur ordinateur comme sur mobile, sans installation obligatoire.

La version installée réutilise le même comparateur Svelte. Le stockage dépend des quotas et de l’espace de l’appareil ; il peut être libéré par le système. L’installation sur iOS doit être suivie du téléchargement depuis l’application ouverte sur l’écran d’accueil.

Voir [PWA : utilisation, déploiement et tests](docs/PWA.md).

## Base biblique

`npm run build` récupère automatiquement `bible.db` depuis la branche `main` de [French-Bibles](https://github.com/Heliumrich/French-Bibles) et prépare un snapshot versionné dans `data/french-bibles/`. Le tag réel fournit la version affichée ; le SHA-256 du fichier identifie son contenu et renouvelle les caches, sans constante à modifier à la main.

Le fichier historique `data/bible.db` et ses replis sont supprimés. Le site classique et la PWA utilisent exclusivement la base synchronisée dans `data/french-bibles/` ; le build en exporte une copie statique pour le téléchargement sur téléphone. Le serveur ouvre le chemin absolu choisi au build, en mode SQLite immutable, et l’indique dans ses logs. Son dossier de lancement n’affecte pas le choix de la base. Aucun `.env` n’est nécessaire pour la Bible. Voir [gestion de la base et déploiement VPS](data/README.md).

La PWA continue à proposer séparément les nouvelles releases à l’utilisateur. Une mise à jour du serveur ou de l’interface ne force jamais le téléchargement de la base sur le téléphone.

## Organisation du dépôt

```text
.
├── .github/workflows/       CI GitHub Actions
├── data/                    base SQLite et documentation associée
├── docs/                    choix d’architecture
├── public/                  icônes, textures et polices locales
├── scripts/                 garde-fous du dépôt
└── src/
    ├── components/          composants Astro et îlots Svelte
    ├── layouts/             structure HTML partagée
    ├── lib/                 Directus, Bible, catalogues et utilitaires
    ├── pages/               routes Astro et unique endpoint serveur
    └── styles/              tokens, thèmes et styles globaux
```

## Routes principales

| Route | Contenu |
|---|---|
| `/` | Accueil éditorial |
| `/scriptorium` | Présentation du pupitre de lecture |
| `/scriptorium/comparateur` | Comparateur biblique |
| `/scriptorium/bibliotheque` et `/scriptorium/bibliotheque/[slug]` | Catalogue des ouvrages et lecteur EPUB |
| `/art` | Accueil local de la galerie |
| `/oeuvres` et `/oeuvres/[slug]` | Catalogue et fiches d’œuvres |
| `/personnalites` et `/personnalites/[slug]` | Catalogue et notices biographiques |
| `/frise` | Frise chronologique des œuvres, des artistes et des mouvements |
| `/prieres` et `/prieres/[slug]` | Mémento et lectures bilingues |
| `/calendrier` | Calendrier liturgique, espace réservé |
| `/musique` | Accueil de la collection musicale |
| `/musique/albums` et `/musique/albums/[slug]` | Catalogue des albums et fiches avec crédits et liens d’écoute |
| `/musique/artistes` et `/musique/artistes/[slug]` | Catalogue des artistes musicaux et albums associés |
| `/a-propos` | Présentation et colophon |
| `/api/bible/verses` | Seule route exécutée côté serveur |

Les anciennes adresses de la galerie et du comparateur renvoient `404`. Les pages et les liens internes utilisent les chemins publics des catalogues et du comparateur.

## Déploiement

Chaque build génère aussi `sitemap.xml` pour `literae.ch`, `sitemap-art.xml` pour `art.literae.ch` et `robots.txt` pour les annoncer aux moteurs de recherche. Les sitemaps suivent les URL canoniques des pages HTML effectivement générées, y compris les fiches Directus ; ils excluent les redirections, les catalogues JSON, l’API et la base biblique. Les domaines suivent `PUBLIC_MAIN_SITE_URL` et `PUBLIC_ART_SITE_URL`.

Les pages utilisent des URL sans slash final, sauf les racines des domaines (`/`). `trailingSlash: 'never'` dans Astro aligne le serveur sur les liens internes, les URL canoniques et les sitemaps. Le serveur Node redirige les pages terminées par `/` vers la version sans slash avec un statut 301, en conservant les paramètres. Le service worker applique la même règle au comparateur hors ligne.
Le build vérifie que chaque URL des sitemaps correspond à une page générée qui se déclare elle-même canonique et respecte la politique `trailingSlash`. Le fichier robots.txt exclut les descripteurs Deep Zoom `.dzi` sous `/art-media/`.

Le [modèle Nginx](docs/nginx-scriptorium.conf) sert la page Astro `/art` à la racine publique `https://art.literae.ch/`. Le chemin interne `/art` répond `404` sur les deux domaines publics. L’hôte `www.literae.ch` redirige vers `literae.ch` en conservant le chemin et la requête.

Le build produit :

- `dist/client`, qui contient les pages, les ressources statiques et leurs variantes précompressées en Brotli et gzip ;
- `dist/server`, qui contient le serveur Node minimal nécessaire au seul endpoint SQLite.

```bash
git pull
npm ci
npm run build
# Sur le VPS actuel :
sudo systemctl restart scriptorium.service
```

Le build inclut le chemin absolu du snapshot SQLite utilisé pour générer le comparateur ; le serveur retrouve sa base quel que soit son dossier de lancement. Reconstruire puis redémarrer applique une nouvelle base. Si le projet est déplacé, reconstruire pour enregistrer son nouveau chemin. Un `git pull` seul ne déclenche pas le build. Après chaque changement dans Directus, reconstruisez puis redéployez le site.

### Brotli et gzip sur le VPS

Le build précompresse les pages HTML, les scripts, les styles, les données, le WASM et les SVG. Il écarte les petits fichiers, les variantes plus lourdes que l’original, les images matricielles et les polices. Les originaux dans `dist/client` restent disponibles.

1. Installer `nginx-mod-brotli` depuis EPEL sur AlmaLinux 10 avec le paquet Nginx de la distribution. Le module doit correspondre à la version de Nginx installée. Vérifier que les modules `ngx_http_brotli_static_module` et `ngx_http_brotli_filter_module` sont chargés.
2. Copier [le bloc des fichiers statiques](docs/nginx-literae-static.inc) vers `/etc/nginx/literae-static.inc`. Le modèle utilise `root /var/www/scriptorium/dist/client;`. Vérifier que ce dossier contient `index.html` après le build et que Nginx peut le lire. Adapter le chemin si le dépôt se trouve ailleurs.
3. Appliquer le [modèle de vhosts](docs/nginx-scriptorium.conf), reconstruire le site et exécuter `sudo nginx -t && sudo systemctl reload nginx`. `brotli_static on` et `gzip_static on` servent les `.br` et `.gz` du build. L’encodage à la volée est désactivé. Les routes serveur restent relayées à Astro.

Sur les deux domaines, vérifier par `GET` qu’un JS et une page renvoient `Content-Encoding: br` avec `Accept-Encoding: gzip, br`, `Content-Encoding: gzip` avec `Accept-Encoding: gzip` et le fichier original avec `Accept-Encoding: identity`. Vérifier `Vary: Accept-Encoding` dans les trois cas. Le cache des tuiles `/art-media/` conserve sa propre configuration.

La CI GitHub exécute automatiquement les contrôles TypeScript, la vérification de la frontière statique et le build sur les pushes vers `main` et les pull requests.
