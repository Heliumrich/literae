## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Documentation Astro Framework

Full documentation: [https://docs.astro.build](https://docs.astro.build)
- [Adding pages, dynamic routes, or middleware](https://docs.astro.build/en/guides/routing/)
- [Working with Astro components](https://docs.astro.build/en/basics/astro-components/)
- [Using React, Vue, Svelte, or other framework components](https://docs.astro.build/en/guides/framework-components/)
- [Adding or managing content](https://docs.astro.build/en/guides/content-collections/)
- [Adding styles or using Tailwind](https://docs.astro.build/en/guides/styling/)
- [Supporting multiple languages](https://docs.astro.build/en/guides/internationalization/)

## Documentations utiles au projet
- [API Directus](https://directus.com/docs/api)
- [API Infomaniak](https://developer.infomaniak.com/docs/api) en particulier la partie sur le Public Cloud
- [Public Cloud Infomaniak](https://docs.infomaniak.cloud/)
- [FAQ Infomaniak](https://www.infomaniak.com/fr/support/faq/admin2)
- [OpenSeaDragon API](https://openseadragon.github.io/docs/)

## Skills du projet

- [Préparer un EPUB](.agents/skills/prepare-epub/SKILL.md) — produire et publier la paire web et liseuse pour un ouvrage ou une Bible.
- [Importer dans la galerie](.agents/skills/import-gallery/SKILL.md) — préparer et publier les pyramides Ceph, remplacer une image et recalculer la sélection.
- [Créer un artiste](.agents/skills/create-artist/SKILL.md) — renseigner la fiche, la description courte et la biographie.
- [Créer une œuvre](.agents/skills/create-artwork/SKILL.md) — identifier l’exemplaire, établir son attribution et rédiger la notice.
- [Créer un album musical](.agents/skills/create-music-album/SKILL.md) — identifier l’enregistrement, renseigner les pistes, créer les artistes principaux et lier leurs rôles.

## Sources éditoriales

Exclure les documents du concile Vatican II des sources utilisées pour étayer une affirmation.

Saisir les descriptions et biographies de Directus avec des espaces ordinaires. Le [rendu Astro](src/lib/french-typography.ts) applique les espaces insécables de la ponctuation française au build.

## Bilans de tâche

Présenter les résultats, les vérifications et les points en suspens uniquement dans la conversation. Garder les journaux et rapports de travail hors du dépôt. Injecter les secrets dans la session et garder leurs valeurs hors du dépôt et de la conversation.
