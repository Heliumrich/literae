---
name: create-music-album
description: Identifier et publier un album de musique dans Literae à partir de liens Spotify ou YouTube, rédiger sa notice et ses pistes, créer les artistes musicaux et lier leurs crédits Directus.
---

# Créer un album musical

## Accès Directus

Pour publier via l’API, injecter `DIRECTUS_TOKEN` avec les droits de lecture, de création et de modification nécessaires sur `musical_artists`, `albums` et `albums_musical_artists`. Pour les images à importer, prévoir aussi l’envoi de fichiers via Directus dans `albums/image` pour les pochettes et `musical_artists/image` pour les portraits.

## Identifier l’enregistrement

1. Traiter une fiche par enregistrement ou édition. Confirmer le titre, les interprètes, le label, l’année de parution et le contenu à partir des liens fournis. Prendre un lien Spotify d’album (`/album/`) et, pour YouTube, une playlist de l’album ou la vidéo de l’enregistrement intégral. Pour un lien vidéo qui ouvre une playlist, utiliser le lien de la playlist vérifiée.
2. Comparer les liens aux crédits du label, du livret ou de l’ensemble. Une même œuvre peut exister dans plusieurs interprétations, éditions et découpages. Si les liens divergent, établir quelle édition fonde la fiche, présenter l’autre lien comme une interprétation distincte s’il est retenu et garder les pistes et crédits de l’édition décrite.
3. Rechercher d’abord l’album par titre, slug et liens d’écoute dans `albums`. Comparer les crédits, les pistes et la référence du disque avant de créer une fiche. Réutiliser la fiche de la même édition. Pour un nouveau slug, distinguer au besoin le chef, l’ensemble ou l’édition.

Vérifier les noms, dates et titres d’œuvres dans les notices d’autorité de la [BnF](https://data.bnf.fr/). Pour comparer les éditions et leurs pistes, rechercher la parution précise dans [MusicBrainz](https://musicbrainz.org/). Confirmer avec le label ou le livret quand les données divergent.

Pour les artistes et les albums, choisir les [étiquettes dans la collection correspondante](../../../docs/CONTENT-TAGS.md).

## Choisir et rédiger les fiches d’artistes

- Lier les compositeurs nommés qui structurent le programme, le chef crédité et les orchestres, chœurs, ensembles ou communautés qui assurent l’essentiel de l’interprétation. Un même ensemble peut couvrir plusieurs fonctions. Si le disque distingue le chœur et l’orchestre, suivre cette distinction.
- Pour les chanteurs et instrumentistes individuels, réserver une fiche au soliste principal dont le parcours est documenté. Citer dans la notice les autres solistes et leurs voix ou instruments lorsque les crédits éclairent l’enregistrement.
- Chercher dans `musical_artists` par nom, variantes et slug. Pour chaque nouvelle fiche, renseigner `name`, `slug`, `types`, `description`, `tags` et les liens officiels confirmés dans `website`, `youtube` et `spotify`.
- Écrire en français un paragraphe soutenu et sobre qui situe la personne ou l’ensemble. Évoquer une formation, une fondation, un répertoire, une étape du parcours ou une manière d’interpréter, selon les faits attestés. Les `types` décrivent l’activité générale de l’artiste.

Exemples de notices d’un chef et d’un chœur. [Trevor Pinnock](https://literae.ch/musique/artistes/trevor-pinnock) · [Monteverdi Choir](https://literae.ch/musique/artistes/monteverdi-choir)

## Rédiger la fiche d’album

1. Renseigner `title`, `slug`, `description`, `tags` et les liens dans `spotify_url` et `youtube_url`. Saisir la date ou la période de composition attestée dans `creation_year` et l’année de parution de l’édition décrite dans `release_year`.
2. Rédiger un ou deux paragraphes en français soutenu. Situer l’œuvre, son époque, son usage liturgique ou son texte si pertinent, puis préciser ce qui distingue cet enregistrement, ses interprètes et les circonstances documentées. Citer les solistes complémentaires en prose si leur présence est utile.
3. Ajouter à `description` la section Markdown `### Liste des titres` et une liste numérotée complète dans l’ordre de l’édition. Garder les titres de la source, ses mouvements et, au besoin, des sous-titres par partie ou disque. Pour une vidéo intégrale, ajouter les horodatages vérifiés. Comparer le nombre de pistes, leur ordre et les reprises avec la source.

Exemples d’une vidéo intégrale et d’un album réparti en plusieurs parties. [Jubilate Deo](https://literae.ch/musique/albums/jubilate-deo-floriani) · [Messiah](https://literae.ch/musique/albums/messiah-hwv-56-pinnock)

## Portraits et pochettes

Prendre les images immédiatement disponibles dans les pages déjà consultées pour la fiche, notamment les notices BnF, MusicBrainz, le label ou le site officiel, ou regarder la fiche Wikipédia. Vérifier l’identité de l’artiste ou l’édition exacte de la pochette, ainsi que les conditions de réutilisation. Si aucune image ne convient à l’issue de ce contrôle, poursuivre la création avec le champ vide et indiquer dans la conversation les artistes ou albums auxquels il manque une image. [Champs, préparation et envoi WebP dans Directus](../../../docs/DIRECTUS-IMAGES.md)

## Lier les rôles et vérifier

Créer une ligne par couple album–artiste dans `albums_musical_artists`, la collection intermédiaire exposée par `albums.artists`. Renseigner `albums_id`, `musical_artists_id`, `roles` et `sort`. Utiliser un seul tableau de rôles pour plusieurs contributions de la même personne ou formation, puis ordonner les lignes selon les crédits de l’édition. Pour un artiste déjà lié, compléter la ligne existante.

Les valeurs actuellement proposées dans `roles` sont `composer`, `conductor`, `singer`, `instrumentalist`, `choir`, `orchestra`, `ensemble` et `arranger`. Renseigner le rôle joué sur cet album. Un chef qui pratique aussi un instrument conserve les deux activités dans ses `types`, et reçoit `conductor` pour un album qu’il dirige. [Lecture des crédits par le site](../../../src/lib/music-server.ts)

Relire la fiche et les relations dans Directus avant de passer les artistes liés et l’album à `published`. Après reconstruction du site, vérifier la page album, la liste des titres, les liens d’écoute, l’ordre des rôles et la présence de l’album sur les pages des artistes.
