---
name: prepare-epub
description: Préparer, vérifier et publier dans Directus les éditions EPUB web et téléchargeable d’un livre ou d’une Bible pour la bibliothèque Literae.
---

# Préparer un EPUB pour la bibliothèque

## Accès Directus

La préparation locale utilise les fichiers source. Pour publier, injecter `DIRECTUS_TOKEN` avec la lecture de `artists` et `books`, l’envoi des fichiers sur `local`, la modification de leurs métadonnées et la création ou la modification de la fiche livre et de ses relations d’éditions. Si l’auteur manque, voir les [accès pour créer sa fiche](../create-artist/SKILL.md#accès-directus). Les repères doctrinaux utilisent le même jeton avec les [droits sur les repères et leurs liaisons](../../../docs/AUTHOR-DOGMAS.md#renseigner-les-repères-dun-auteur).

## Établir et nettoyer la source

1. Identifier l’auteur, le titre, la traduction, l’édition, les droits et la source. Pour un export Wikisource, comparer la transcription et le fac-similé lorsque le texte, les appels de notes ou les limites d’un chapitre sont ambigus. Vérifier que l’ouvrage est complet et signaler dans l’avis d’édition les lacunes attestées.
2. Conserver les textes liminaires historiques, les titres, les emphases et les crédits. Simplifier la garde et l’avis bibliographique, retirer les pages en double et les artefacts de l’export. Vérifier les appels en double avec la source avant de les retirer. Une même note peut avoir plusieurs appels légitimes.
3. Retirer toutes les tables des matières du corps **dans les deux variantes**. Retirer aussi du manifeste OPF et du spine le XHTML d’une table occupant une page dédiée. Le sommaire de l’ouvrage est le document de navigation EPUB 3 (`properties="nav"`, `epub:type="toc"`). Conserver un NCX synchronisé s’il sert de secours. Découper les gros XHTML sur les limites de chapitres ou de paragraphes et vérifier tous les liens après découpage.

Pour reconstruire un export Pandoc ou un lot de sources hétérogènes, utiliser [prepare-patristic-epubs.py](../../../scripts/prepare-patristic-epubs.py) ou [prepare-library-epubs.py](../../../scripts/prepare-library-epubs.py) avec un catalogue vérifié, un dossier d’originaux et un dossier de sortie. Pour ajuster le nom d’auteur ou son classement dans l’OPF, utiliser [set-epub-author.py](../../../scripts/set-epub-author.py).

## Produire les deux éditions

Exécuter depuis la racine du dépôt avec Python et `lxml`. La variable `travail` désigne le dossier hors du dépôt qui contient l’original corrigé ou la variante liseuse.

```bash
python scripts/prepare-reader-epub.py "$travail/source-corrigee.epub" "$travail/lecture-web.epub" \
  --download "$travail/liseuse.epub" --report "$travail/rapport-notes.json"
```

- **Web**. Chaque partie déclare dans son `head` les liens `rel="literae-notes"` vers ses fichiers. Les appels `.literae-noteref`, `epub:type="noteref"` et `role="doc-noteref"` pointent vers des fragments dans `literae-notes/`. Les XHTML de notes figurent au manifeste et au spine avec `linear="no"`, hors des deux sommaires. Le lecteur précharge les notes de la partie courante et de ses voisines immédiates, puis ouvre la note au clic. [Contrat du lecteur et contrôles](../../../docs/EPUB-NOTES.md)
- **Liseuse**. Garder les notes à leur emplacement ordinaire, avec les appels et les retours internes. Cette édition sert au téléchargement.
- **Les deux**. Normaliser la ponctuation française, conserver les véritables avant-propos et produire une paire même en l’absence de notes. Appliquer la garde commune aux deux sorties avec `prepare-epub-frontmatter.py`, en choisissant `--kind web` puis `--kind download`. La version web utilise un SVG intégré et la liseuse un JPEG baseline qui sert aussi de couverture de carte Directus. [Préparation des couvertures](../../../docs/EPUB-COVERS.md#préparation)

## Bibles

- Appliquer la préparation commune. Quand la source le permet, utiliser un XHTML par chapitre biblique. Vérifier l’ordre des Testaments, des livres et des chapitres, la conservation des versets et des notes, ainsi que le canon de l’édition. Une Bible catholique complète compte 46 livres dans l’Ancien Testament et 27 dans le Nouveau. Examiner les doublons et les passages de formes longue et courte dans les éditions composites.
- Dans l’EPUB web, garder les numéros de versets visibles et muets pour le TTS. Ajouter `data-tts-ignore=""` à l’élément qui contient le numéro. Pour un numéro en texte brut, `data-tts-verse-prefix="12."` sur le paragraphe identifie son préfixe sans déplacer les nœuds de texte. [mark-bible-verse-numbers.py](../../../scripts/mark-bible-verse-numbers.py) traite les éléments `.verse-number` de Crampon et Sacy. `--glaire` traite aussi les préfixes en texte brut des XHTML de chapitre de Glaire 1905. Pour une autre source, examiner son balisage avant d’appliquer la convention. Laisser audibles les numéros de chapitre et les paragraphes numérotés dans les ouvrages de prose. Vérifier un verset et, si disponible, un titre et un résumé cliquable dans la liseuse. La variante téléchargeable conserve sa numérotation d’origine.
- Si une révision web change seulement ces attributs et préserve les nœuds, leurs caractères et l’ordre des sections, renseigner `literae_previous_reader_file_id` avec l’UUID de la version web précédente pour transférer les signets existants.
- Si une traduction ou son découpage change, vérifier le profil biblique associé à l’UUID du livre dans Directus. Crampon, Glaire et Sacy utilisent `CRA`, `GLA` et `SAC`. Les autres ouvrages utilisent Fillion pour les renvois. Vérifier les variantes de numérotation, notamment les Psaumes. Les signets utilisent l’UUID du **fichier** web. [Profils et concordance](../../../docs/EPUB-NOTES.md#conventions-profils-et-concordance)
- Ouvrir une note dans chaque Testament qui en contient et vérifier les renvois vers le comparateur. Les [tests navigateur des Bibles](../../../tests/e2e/bible-notes.spec.ts) couvrent ces cas. Une mise à jour des données du comparateur suit [son propre circuit de publication](../../../data/README.md).

## Vérifier et publier

1. Passer EPUBCheck sur les deux fichiers finaux. Comparer le texte et les notes à la source et vérifier la garde, la navigation EPUB 3, le NCX éventuel et les cibles de liens. Dans le web, vérifier la préparation de la note avant le clic et la reprise au même endroit après fermeture.
2. Réutiliser la fiche d’auteur dans `artists` ou la [créer si nécessaire](../create-artist/SKILL.md). Dans `books`, renseigner titre, présentation, couverture, auteur et les deux relations de fichiers. Renseigner un `slug` court et unique avec le nom usuel de l’auteur et les mots utiles du titre (`augustin-confessions`). Garder le slug si le titre ou l’édition change. Choisir les [étiquettes de la bibliothèque](../../../docs/CONTENT-TAGS.md). Le catalogue inclut les livres avec `archived=false`.
3. Pour chaque nouvel auteur de la bibliothèque, vérifier ses repères doctrinaux et établir les liaisons documentées. Chercher d’abord un repère existant qui convient et contrôler les liaisons déjà présentes. Choisir des sources historiques ou ecclésiastiques à l’exclusion des documents de Vatican II. [Repères doctrinaux des auteurs](../../../docs/AUTHOR-DOGMAS.md#renseigner-les-repères-dun-auteur)
4. Publier les deux EPUB et la couverture sur `local`, contrôler les octets publics et apparier les éditions avec les UUID réciproques. [Envoi et relations Directus](../../../docs/EPUB-ASSET-PUBLICATION.md)
5. Reconstruire avec `npm run build`. Vérifier le catalogue, la fiche, le lien d’auteur, les repères doctrinaux, la garde, le sommaire, l’ouverture d’une note et le téléchargement dans un navigateur vierge. Après déploiement, vérifier la fiche publique avec les fichiers réellement servis. Garder les EPUB, les journaux et les jetons hors de Git.
