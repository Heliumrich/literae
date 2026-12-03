# Galerie Deep Zoom

Astro construit les fiches et les catalogues à partir de Directus. La visionneuse OpenSeadragon charge l’aperçu, puis les tuiles visibles par l’URL de même origine `/art-media/`. Le bucket Ceph reste privé. Pour préparer et publier une image, suivre [Importer dans la galerie](../.agents/skills/import-gallery/SKILL.md).

## Directus

Le champ facultatif `artworks.deep_zoom_key` est une chaîne accessible en lecture au rôle Public pour les œuvres publiées. Sa forme est `<uuid-de-l-œuvre>/<empreinte-hexadécimale-de-24-caractères>`. Elle identifie une version d’image indépendamment du titre et du slug. Le build inclut les œuvres publiées dont la clé est valide dans les catalogues, les fiches et les collections d’artistes.

## Relais sur AlmaLinux

Le relais Node.js accepte les lectures des descripteurs, tuiles et aperçus dont les chemins respectent le format de publication. Il écoute sur `127.0.0.1:4392`. Le service `literae-art-media.service` utilise le code et les dépendances installés dans `/opt/literae-art-media`, indépendamment des builds du site. Utiliser une clé dédiée limitée à `s3:GetObject` sur le bucket. Stocker les cinq variables `ART_S3_*` dans `/etc/literae/art-media.env` avec le mode `0600` et le propriétaire `root`.

Pour renouveler les identifiants, éditer `ART_S3_KEY` et `ART_S3_SECRET` avec `sudoedit` et redémarrer `literae-art-media`. Vérifier par un `GET` direct sur `http://127.0.0.1:4392/art-media/<clé>/image.dzi` pour interroger le relais sans cache Nginx.

```ini
[Unit]
Description=Relais de tuiles Literae
After=network-online.target
Wants=network-online.target

[Service]
DynamicUser=yes
WorkingDirectory=/opt/literae-art-media
EnvironmentFile=/etc/literae/art-media.env
Environment=NODE_ENV=production
ExecStart=/usr/bin/node /opt/literae-art-media/art-media-server.mjs
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6
MemoryMax=256M

[Install]
WantedBy=multi-user.target
```

Les deux hôtes HTTPS du [vhost Nginx](nginx-scriptorium.conf) incluent `/etc/nginx/literae-art-media.inc`. Ce bloc relaie `/art-media/` vers le port 4392 et utilise `proxy_cache $literae_art_cache_zone` avec la [configuration des zones](nginx-00-literae-art-cache.conf). Les descripteurs, aperçus et niveaux jusqu’à 12 disposent de 2,5 Gio. Les autres niveaux utilisent la zone de 1,5 Gio. Valider avec `nginx -t` avant rechargement. Contrôler un DZI et un WebP sur les deux domaines, puis le statut `X-Art-Cache: HIT` à la seconde lecture.

Dans le bloc `location /art-media/` de `/etc/nginx/literae-art-media.inc`, utiliser le groupe `upstream` défini dans le même fichier `conf.d` que les zones de cache. Aligner les directives suivantes et conserver les autres paramètres de la location.

```nginx
proxy_pass http://literae_art_media;
proxy_http_version 1.1;
proxy_set_header Connection "";
proxy_cache_lock on;
```

Le pool réutilise jusqu’à huit connexions inactives par worker entre Nginx et Node. Le verrou de cache laisse une seule requête remplir une entrée vide pendant que les demandes concurrentes du même objet attendent. Les visiteurs utilisent HTTP/2 côté Nginx. Le relais utilise un seul client S3 dont le SDK réutilise les connexions HTTPS en HTTP/1.1.

Sur le VPS, `deploy` reconstruit le site, redémarre Astro et lance le préchauffage en arrière-plan. Pour relancer celui-ci, utiliser `sudo systemctl start --no-block literae-art-cache-warm.service`. Le [script de préchauffage](../scripts/warm-art-cache.mjs) parcourt le catalogue publié du niveau le moins détaillé au plus détaillé, jusqu’à 2,2 Gio estimés ou jusqu’au seuil d’espace libre. Les autres tuiles entrent dans le cache à la première demande.

## Aperçu local

Lancer `node scripts/art-media-server.mjs` avec les variables du bucket, puis `astro dev --background`. Le serveur de développement relaie `/art-media/` au port 4392. Pour prévisualiser une clé avant de modifier Directus, définir `ART_MEDIA_PILOT_MANIFEST` sur le chemin absolu d’un JSON UUID → clé de pyramide. En production, retirer cette variable pour utiliser le champ Directus. Les tests Playwright sur un build utilisent le vrai relais avec `ART_MEDIA_TEST_PROXY=http://127.0.0.1:4392`.
