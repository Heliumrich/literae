# Stockage local de la bibliothèque

Directus utilise `local` pour les EPUB et les couvertures. Les dossiers File Library sont des dossiers logiques. Les pyramides Deep Zoom utilisent leur propre bucket privé et leur relais. Voir cette page pour configurer ou diagnostiquer le volume local et la [procédure de publication](EPUB-ASSET-PUBLICATION.md) pour l’envoi des EPUB.

## Configuration du conteneur

Ajouter ces réglages au compose Directus existant.

```yaml
services:
  directus:
    environment:
      # Conserver ici les variables existantes de DB, Redis, S3, etc.
      STORAGE_LOCATIONS: "s3,local"
      STORAGE_LOCAL_DRIVER: local
      STORAGE_LOCAL_ROOT: /directus/uploads
    volumes:
      - ./uploads:/directus/uploads:Z
      - ./extensions:/directus/extensions
      - ./schema:/directus/schema
```

L’ordre `s3,local` conserve S3 comme destination par défaut. Le suffixe `:Z` donne au conteneur
l’accès SELinux au répertoire des uploads sur AlmaLinux.

Depuis le dossier du compose Directus, recréer le conteneur et vérifier ses droits sur le volume.

```bash
docker compose up -d directus
docker compose exec --user root directus sh -c 'chown node:node /directus/uploads && chmod u+rwx /directus/uploads'
```

Les fichiers locaux survivent à la recréation du conteneur grâce au montage
`./uploads`. Inclure ce répertoire dans les sauvegardes du serveur.
