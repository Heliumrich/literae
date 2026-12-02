# Publier les fichiers EPUB dans Directus

Appliquer cette procédure après la [préparation des deux variantes](../.agents/skills/prepare-epub/SKILL.md). Pour configurer ou réparer le volume du CMS, voir [Stockage local de la bibliothèque](DIRECTUS-LOCAL-LIBRARY.md).

1. Envoyer séquentiellement l’EPUB web dans `books/ebooks`, l’EPUB liseuse dans `books/dl_ebooks` et la couverture dans `books/images`. Dans chaque requête multipart, placer `storage=local` avant le fichier. Attendre la réponse complète de Directus avant de passer au fichier suivant.
2. Comparer la taille annoncée, la taille reçue et le SHA-256 de la réponse publique aux octets préparés. Attribuer un nouvel UUID à chaque EPUB dont le contenu change. Après un envoi interrompu, établir son état avant de relancer avec un nouvel UUID. Le nettoyage différé d’un envoi en échec peut supprimer des octets réécrits sur le même UUID. [Implémentation Directus](https://github.com/directus/directus/blob/main/api/src/services/files.ts)
3. Dans `directus_files.metadata`, renseigner `literae_download_file_id` sur le fichier web et `literae_reader_file_id` sur le fichier liseuse. Conserver les métadonnées éditoriales et utiliser des libellés concordants pour les traductions.
4. Lier les deux fichiers au livre avec `ebook_files` et `ebook_download_files`. Aligner le nombre et l’ordre des éditions dans les deux relations. Lors d’une mise à jour, conserver les lignes de liaison et l’ordre des autres éditions.
5. Reconstruire et déployer le site, puis tester les URL publiques dans un navigateur vierge. Conserver les anciens fichiers tant que les pages déjà servies peuvent utiliser leurs URL.
