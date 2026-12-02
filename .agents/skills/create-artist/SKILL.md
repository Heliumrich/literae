---
name: create-artist
description: Créer ou compléter une fiche d’artiste dans Directus pour Literae, avec une description courte et une biographie historique.
---

# Créer ou compléter un artiste

1. Rechercher le nom, les variantes et le slug dans `artists`. Réutiliser la fiche existante quand elle correspond à la personne. Consulter quatre ou cinq notices publiées pour reprendre les conventions du site et vérifier les informations dans des sources historiques, des catalogues de musées ou des notices d’autorité.
2. Renseigner le nom d’usage, le slug, le type, les dates attestées, les étiquettes et le portrait selon les conventions de la collection. Pour le portrait, relever l’auteur, la provenance et les conditions de réutilisation.
3. Écrire en français dans un registre soutenu et solennel, avec une retenue inspirée du Grand Siècle. Prendre appui sur des faits précis comme une commande, une école ou un tournant de carrière.

## Accès Directus

Pour publier via l’API, injecter `DIRECTUS_TOKEN` avec les droits de lecture et de création ou de modification nécessaires dans `artists`. Pour un nouveau portrait, ajouter le droit d’envoyer un fichier dans le dossier Directus prévu.

## Description courte

Ouvrir sur la place de l’artiste dans son époque, ce qui distingue son œuvre ou le milieu où il travailla. Le nom et la date de naissance figurent déjà dans l’en-tête de la fiche.

## Biographie

Relier le parcours de vie au cheminement artistique. Évoquer la formation, les maîtres, les déplacements, les commandes ou les mécènes qui éclairent les étapes de l’œuvre. Donner les dates qui permettent de suivre ce parcours et expliquer les évolutions de style à partir de faits précis.

Préciser la religion et la confession lorsqu’elles sont attestées, en nommant par exemple le catholicisme, le luthéranisme ou l’appartenance à une Église réformée. Distinguer l’éducation religieuse, la pratique connue, une conversion et les changements d’appartenance au fil de la vie. Évoquer la franc-maçonnerie, une dissidence ou une controverse doctrinale si les sources l’établissent. Les commandes religieuses et le sujet des tableaux renseignent sur le contexte de travail. La confession personnelle se vérifie par des sources biographiques. Signaler une incertitude quand les sources divergent ou restent lacunaires.

Rédiger la biographie en Markdown et placer les liens de référence à la fin. Pour un lot consacré à `WIP`, vérifier la valeur exacte du champ avant écriture et reprendre uniquement les champs demandés.

Pour l’arrivée d’un auteur dans la bibliothèque, vérifier et lier ses [repères doctrinaux](../../../docs/AUTHOR-DOGMAS.md#renseigner-les-repères-dun-auteur).
