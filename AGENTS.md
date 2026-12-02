## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Documentation

Full documentation: https://docs.astro.build

Consult these guides before working on related tasks:

- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)

## Bibliothèque et EPUB

Dans les deux variantes, retirer du texte toutes les tables des matières
imprimées ou ajoutées par l’export. Utiliser la navigation EPUB 3 et, si présent,
conserver le NCX synchronisé comme secours pour les anciennes liseuses.

### Ouvrages courants

- Suivre le [parcours de préparation et de publication](docs/EPUB-WORKFLOW.md). Vérifier le texte, la navigation, les appels de notes et les crédits d’un export avec la source avant de le traiter.
- Préparer une édition web avec les notes en surimpression et une édition pour liseuse avec ses notes et retours ordinaires. Utiliser le [format commun des notes](docs/EPUB-NOTES.md) et les [couvertures de la bibliothèque](docs/EPUB-COVERS.md).
- Publier dans Directus sur `local`. Les deux relations du livre suivent le même ordre et les deux fichiers indiquent l’UUID de leur correspondant. Voir les [règles de publication](docs/EPUB-ASSET-PUBLICATION.md) et la [procédure de stockage local](docs/DIRECTUS-LOCAL-LIBRARY.md).

### Bibles

- Appliquer la préparation EPUB commune, puis contrôler la répartition des notes par chapitre biblique, le sommaire et les livres canoniques de l’édition. Voir les [contrôles propres aux Bibles](docs/EPUB-WORKFLOW.md#bibles).
- Si une traduction ou son découpage change, vérifier le profil de lecture et la concordance avec le comparateur. Le profil utilise l’UUID du livre et les signets utilisent l’UUID du fichier EPUB web. Voir les [conventions de références bibliques](docs/EPUB-NOTES.md#conventions-profils-et-concordance).

## Galerie Deep Zoom

- Les pyramides utilisent un bucket S3 privé dédié et le relais `/art-media/`. Voir la [procédure galerie](docs/ART-DEEP-ZOOM.md).
- Pour rédiger ou compléter les fiches Directus, suivre les guides [Créer un artiste](.agents/skills/create-artist/SKILL.md) et [Créer une œuvre](.agents/skills/create-artwork/SKILL.md).
- Pour un lot de liens institutionnels, suivre [l’import depuis une URL](docs/ART-DEEP-ZOOM.md#importer-depuis-une-url). Traiter une œuvre à la fois et attacher sa `deep_zoom_key` dans Directus après vérification.
- Pour les œuvres d’atelier, les copies et les attributions incertaines, suivre les [règles d’attribution](docs/ART-DEEP-ZOOM.md#attribuer-une-œuvre).
- À la fin de chaque lot d’ajouts, générer puis appliquer le plan de [recalcul de la sélection](docs/ART-SELECTION.md#exécution) avant de reconstruire le site.
- Limiter le débit des suppressions sur S3 et vérifier les références dans Directus et sur les pages prérendues servies en production avant de retirer des fichiers.
