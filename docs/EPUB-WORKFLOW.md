# Préparer un ouvrage pour la bibliothèque

## Ouvrages courants

1. Conserver l’original à part. Vérifier dans la source le texte, l’édition, l’auteur, la traduction, les chapitres, les appels de notes et leurs retours. Dans un export Wikisource, contrôler particulièrement les notes déplacées, les appels répétés, les fragments manquants et les repères de pagination. Garder les crédits et les licences dans l’EPUB. Une correction de l’export se vérifie contre le texte source et se fait dans l’EPUB de travail.
2. Préparer un EPUB 3 à mise en page fluide avec un sommaire hiérarchique. Conserver les préfaces historiques, les titres, les emphases et les liens internes. Découper les gros XHTML sur les limites de chapitres ou de paragraphes. Les [imports précédents](LIBRARY-2026-10.md) et les [éditions patristiques](PATRISTIC-EPUBS.md) donnent des exemples de préparation lorsque la source exige une reconstruction.
3. Normaliser la ponctuation française et obtenir les deux fichiers à partir de l’EPUB validé. Même sans notes, la bibliothèque attend une paire de fichiers pour chaque édition. Exécuter l’outil de préparation sur l’original corrigé ou sur la variante liseuse.

   ```bash
   python scripts/prepare-reader-epub.py source-corrigee.epub lecture-web.epub \
     --download liseuse.epub --report rapport-notes.json
   ```

4. Appliquer la couverture commune aux deux sorties avec [`prepare-epub-frontmatter.py`](../scripts/prepare-epub-frontmatter.py). Vérifier les données bibliographiques dans [le catalogue des gardes](../scripts/catalogs/epub-frontmatter.json). L’outil attend en tête du spine une vraie page de garde XHTML contenant une image ou un SVG. Le web utilise un SVG intégré et le téléchargement une image JPEG baseline. Le JPEG `cover-classic.jpg` sert aussi de couverture de carte dans Directus. Voir [les conventions de couverture](EPUB-COVERS.md).
5. Passer EPUBCheck sur les deux fichiers finaux. Comparer le texte et les notes à la source en tenant compte des corrections déclarées. Contrôler le sommaire, les fragments, la couverture et les notes dans les deux variantes.

### Contrat du lecteur web

Le téléchargement conserve la disposition normale des notes. Dans l’édition web, chaque partie déclare dans son `head` un `<link rel="literae-notes" href="…"/>` par fichier de notes utilisé. Les appels portent la classe `literae-noteref`, `epub:type="noteref"` et `role="doc-noteref"`. Leur lien relatif désigne un identifiant présent dans un XHTML sous `literae-notes/`. Les pages de notes figurent dans le manifeste OPF et dans le spine avec `linear="no"`. Le sommaire EPUB 3 et le NCX restent réservés à la navigation de l’ouvrage.

[`notes.ts`](../src/lib/reader/notes.ts) enregistre ces déclarations et ouvre une copie filtrée de la note dans le dialogue. [`client.ts`](../src/lib/reader/client.ts) détermine la partie courante et ses voisines immédiates à partir du spine linéaire. Le lecteur décompresse leurs notes depuis l’archive web déjà chargée. Les signets CFI dépendent du fichier web sélectionné. Pour valider, ouvrir une note depuis un chapitre chargé, vérifier son contenu, fermer et reprendre la lecture au même endroit. Contrôler que la note courante est prête avant le clic et que les chapitres éloignés ne déclenchent pas de préchargement. Voir [les contrôles de notes](EPUB-NOTES.md#contrôles).

Dans la paire publique des [Confessions, traduction Moreau](https://literae.ch/scriptorium/bibliotheque/confessions-a758f0c9), les deux variantes conservent les renvois bibliques dans le texte. La variante web possède un sommaire EPUB 3 hiérarchique, et la variante liseuse conserve la navigation NCX de l’édition d’origine. Cette paire illustre le cas d’un ouvrage sans notes EPUB structurées. Dans le cas du Disciple, le même mécanisme déplace les quatre notes de crédits Wikisource dans un seul XHTML web et garde leur disposition d’origine dans le téléchargement.

### Exemple de La Douleur

L’ouvrage d’Antoine Blanc de Saint-Bonnet, publié pour la première fois en 1849, reprend la transcription Wikisource de l’édition parisienne de 1911. [`repair-la-douleur-epub.py`](../scripts/repair-la-douleur-epub.py) corrige cet export précis avant la préparation commune. La comparaison avec le fac-similé et la transcription a permis d’identifier quatre marqueurs de continuation ajoutés par WSExport aux chapitres IV, V et dans l’appendice. Le script garde les véritables rappels d’une même note et réunit deux phrases coupées par un saut de page. Le corps, les notes et les crédits sont conservés. L’avis bibliographique remplace le sommaire automatique répété en tête de l’export, tandis que la table de l’édition imprimée reste dans le volume. La variante web répartit les 22 notes de l’ouvrage et les quatre notes de crédits dans dix XHTML. La variante liseuse garde leurs emplacements ordinaires. [Édition de 1911 sur Wikisource](https://fr.wikisource.org/wiki/La_Douleur_%28Blanc_de_Saint-Bonnet%29)

## Bibles

- Utiliser le même format, avec un XHTML de lecture par chapitre biblique lorsque la source s’y prête. Les regroupements de notes suivent les XHTML qui les appellent, ce qui garde le préchargement local au chapitre. Les anciennes versions de l’outil `prepare-bible-notes.py` groupaient les notes par livre biblique. La préparation actuelle passe par `prepare-reader-epub.py`.
- Vérifier l’ordre des Testaments, des livres et des chapitres, ainsi que la conservation des versets, des préfaces et des notes. Pour une Bible catholique complète, contrôler les 46 livres de l’Ancien Testament et les 27 du Nouveau. Examiner spécialement les livres qui peuvent exister en plusieurs états dans une source composite. Le [cas de Sacy](EPUB-COVERS.md#règle-éditoriale) donne un exemple de correction documentée.
- Les références bibliques enrichies dans le texte ou dans une note suivent le profil de traduction de [`bible-profile.ts`](../src/lib/reader/bible-profile.ts). Le profil est associé à l’UUID du livre dans Directus. Crampon, Glaire et Sacy utilisent respectivement les codes `CRA`, `GLA` et `SAC`. Pour les autres ouvrages, les références utilisent Fillion. Une modification de source ou de découpage doit vérifier les conventions de l’édition, notamment la numérotation des Psaumes et la frontière entre les deux Testaments de Crampon. Voir [la concordance](EPUB-NOTES.md#conventions-profils-et-concordance).
- Tester au moins une note de chaque Testament si l’édition en contient, ainsi que les renvois vers le comparateur dans la traduction attendue. Les [tests navigateur des Bibles](../tests/e2e/bible-notes.spec.ts) complètent les tests communs. La [Bible du comparateur](../data/README.md) suit un autre circuit de publication.

Dans la paire publique de la Bible Crampon, les deux variantes conservent 8 908 appels de notes. La variante liseuse les relie aux notes présentes dans les XHTML linéaires. La variante web déclare 1 302 XHTML de notes dans le manifeste et le spine non linéaire, hors du sommaire EPUB 3 et du NCX.

## Directus et publication

1. Vérifier si `artists` contient déjà l’auteur. Créer sa notice si nécessaire et la publier pour que le site affiche son nom et son lien. Renseigner dans `books` le titre, la présentation, les étiquettes, la couverture, l’auteur et les deux relations de fichiers en s’appuyant sur les fiches existantes. Le catalogue public sélectionne les livres avec `archived=false`.
2. Envoyer séquentiellement la variante web dans `books/ebooks`, la variante liseuse dans `books/dl_ebooks` et la couverture dans `books/images`. Dans le multipart, placer `storage=local` avant le fichier. Une modification du contenu EPUB prend un nouvel UUID. Une copie strictement identique vers un autre stockage conserve l’identifiant. Un transfert interrompu doit être diagnostiqué avant toute nouvelle tentative et ne doit pas être réutilisé pour une nouvelle écriture sur le même UUID.
3. Après confirmation de chaque envoi, comparer la taille et le SHA-256 de la réponse publique aux fichiers locaux. Déclarer `literae_download_file_id` dans les métadonnées web et `literae_reader_file_id` dans les métadonnées du téléchargement. Lier les deux fichiers à la même édition dans `ebook_files` et `ebook_download_files`, avec le même ordre et des libellés d’édition concordants.
4. Reconstruire avec `npm run build` et vérifier le catalogue, la fiche et le lien d’auteur. Tester l’ouverture du vrai EPUB web dans un navigateur vierge, le sommaire, la couverture, le dialogue de note et le téléchargement du fichier liseuse. Après rebuild du VPS, vérifier la fiche en production. Garder les anciennes ressources tant que des pages produites avec leurs URL peuvent encore être servies.

Voir les [règles de publication des EPUB](EPUB-ASSET-PUBLICATION.md) et la [procédure de stockage local](DIRECTUS-LOCAL-LIBRARY.md). Garder les fichiers EPUB, le journal de transfert et les jetons en dehors de Git.
