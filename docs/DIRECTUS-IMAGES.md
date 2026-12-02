# Portraits et pochettes dans Directus

| Image | Champ | Dossier Directus |
| --- | --- | --- |
| Autoportrait d’un artiste | `artists.photo` | `artists` |
| Portrait d’un artiste musical | `musical_artists.image` | `musical_artists/image` |
| Pochette d’album | `albums.cover_image` | `albums/image` |

1. Encoder en WebP avec une qualité de 80 à 95 et viser un fichier de moins de 2 Mo.
2. Si le fichier reste trop volumineux, essayer d’abord une réduction à 1/2, puis à 1/3 si nécessaire. Si les dimensions ne sont pas divisibles par 2 ou 3 selon le facteur choisi, retirer quelques pixels sur les bords et en bas. Redimensionner au plus proche voisin (`nearest`) pour conserver les pixels sélectionnés sans mélange, puis réencoder et vérifier le poids.
3. Dans Directus, choisir le stockage `s3`. Pour `POST /files`, placer `storage=s3` avant le fichier et choisir le dossier correspondant. Directus écrit dans le bucket `literae-directus-media`. L’envoi utilise `DIRECTUS_TOKEN` avec le droit de créer un fichier dans le dossier visé.
4. Vérifier que le fichier retourné est sur `s3`, associer son UUID au champ de la fiche et contrôler que l’image s’affiche.
