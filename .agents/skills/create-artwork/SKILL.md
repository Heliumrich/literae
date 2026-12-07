---
name: create-artwork
description: Créer ou compléter une fiche d’œuvre dans Directus pour Literae, établir son attribution et rédiger une notice historique et artistique.
---

# Créer ou compléter une œuvre

1. Identifier l’exemplaire à partir de la notice institutionnelle. Comparer le lieu de conservation, l’inventaire, les dimensions et la date avec le catalogue Directus, surtout si le sujet existe en plusieurs versions. Vérifier la fiche d’artiste et la [créer si nécessaire](../create-artist/SKILL.md).
2. Renseigner les titres, la date, la technique, les dimensions et le lieu de conservation. Choisir les [étiquettes dans le catalogue existant](../../../docs/CONTENT-TAGS.md). Suivre les [règles d’attribution](#attribuer-une-œuvre) pour les ateliers, les copies et les œuvres d’attribution incertaine. Relever les liens de référence dans le journal du lot.
3. Pour la galerie, suivre la [procédure Deep Zoom](../import-gallery/SKILL.md) pour préparer l’image, vérifier la pyramide et associer sa clé à la fiche.

## Accès Directus

Pour publier via l’API, injecter `DIRECTUS_TOKEN` avec la lecture de `artists` et les droits de lecture et de création ou de modification nécessaires dans `artworks`. Pour publier une image sur Ceph, consulter les [accès du skill galerie](../import-gallery/SKILL.md#accès-et-secrets).

## Attribuer une œuvre

S’appuyer sur la notice institutionnelle et les sources disponibles. Privilégier le rattachement à l’artiste lorsque le lien avec son atelier ou son œuvre est documenté. Les cas signalés par un astérisque gardent une brève note d’attribution dans la description.

| Cas | Champ `artist` | Astérisque | Description |
| --- | --- | --- | --- |
| Œuvre de l’artiste seul ou réalisée avec son atelier | Artiste | Aucun | Mentionner la collaboration lorsqu’elle est documentée. |
| Œuvre ou reproduction d’un élève ou de l’atelier, sans participation du maître | Artiste | `*` | Préciser l’attribution à l’élève ou à l’atelier. |
| Copie tardive jugée très fidèle | Artiste | `*` | Indiquer qu’il s’agit d’une copie et identifier le modèle si possible. |
| Œuvre que l’artiste a probablement exécutée | Artiste | `*` | Expliquer le degré de certitude ou les avis divergents. |
| Copie tardive moyennement fidèle, composition nouvelle d’un imitateur présentée sous le nom du maître, ou attribution très peu étayée | Artiste inconnu | Aucun | Préciser le rapprochement ou l’ancienne attribution lorsque les sources le permettent. |

Saisir ` *` à la fin de `title_french`. Le code choisit le premier titre renseigné dans l’ordre `title_french`, `title_original`, `title_english`. En l’absence de titre français, placer le signe à la fin du titre retenu. Le site affiche le titre sans le signe et ajoute l’astérisque au nom de l’artiste. [Code d’affichage](../../../src/lib/directus.ts#L113)

- La copie fidèle de la Madone Bridgewater porte ` *` dans `title_french` et reste rattachée à Raphaël. [Fiche publique](https://art.literae.ch/oeuvres/ng-after-raphael-the-madonna-and-child)
- *La Sainte Famille sous un chêne* reste rattachée à Raphaël. La fiche mentionne le travail avec Giulio Romano. [Fiche publique](https://art.literae.ch/oeuvres/raphael-giulio-sainte-famille-chene)

## Description

Pour chaque personnalité citée dont la fiche est publiée, écrire un lien Markdown vers sa page `/personnalites/` sur Literae. Présenter les sources externes dans la conversation.

Vérifier chaque passage dans la Bible Fillion du comparateur et utiliser exclusivement ses numéros de chapitres et de versets, selon la Vulgate. Saisir les références en texte simple sous la forme `Jean 3:17-21`, `1 Cor 13:4-7` ou `Ps 90:11`. Répéter le nom du livre pour chaque passage d’une série. Quand la source donne deux numérotations, retenir uniquement celle de la Bible Fillion.

Lire quatre ou cinq notices publiées pour guider la rédaction. Écrire une notice brève, historique et artistique, en français soutenu et solennel, avec la retenue du Grand Siècle. Chercher un fait éclairant parmi la commande, le premier lieu d’exposition, l’usage liturgique ou privé, le contexte de production, la provenance ou la place de l’œuvre dans le parcours du peintre.

Retenir les éléments visuels qui ont un sens historique, artistique ou iconographique. Une inscription, un attribut ou un choix de technique peut éclairer le sujet, la dévotion ou la manière de l’artiste. Laisser à l’image les détails immédiatement visibles comme la posture des figures ou leur emplacement.

Lorsque le sujet vient de l’Écriture, citer le livre, le chapitre et les versets du passage représenté. Pour une scène hagiographique ou une interprétation iconographique, préciser la tradition qui l’explique. Pour une bataille, identifier les camps, les circonstances et les enjeux politiques ou religieux de l’époque. Expliquer la place de la défense de la chrétienté quand les faits du sujet l’établissent.

Consulter en priorité la notice du musée et les sources historiques ou bibliographiques. Vérifier les dates, la commande et l’attribution avant d’en faire des affirmations. En cas d’avis divergents, restituer le degré de certitude dans la notice. Pour un lot consacré à `WIP`, vérifier la valeur exacte de `description` avant écriture et reprendre uniquement les fiches demandées.
