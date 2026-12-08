---
name: import-gallery
description: Importer une image d’œuvre depuis une URL ou un original local, publier ou remplacer sa pyramide Deep Zoom sur Ceph et recalculer la sélection Literae.
---

# Importer dans la galerie

## Accès et secrets

- **Directus**. Injecter `DIRECTUS_TOKEN` avec les [droits sur la fiche](../create-artwork/SKILL.md#accès-directus). Le recalcul exige la lecture de toutes les œuvres et de leurs artistes, ainsi que la modification de `artworks.sort`.
- **Ceph**. Injecter la clé d’accès et la clé secrète dans `ART_S3_KEY` et `ART_S3_SECRET`. Si les secrets sont fournis sous `S3_LOGIN` et `S3_TOKEN`, transmettre leurs valeurs respectivement aux deux variables attendues. L’envoi vérifié exige `s3:ListBucket`, `s3:GetObject` et `s3:PutObject`. Une suppression demandée exige aussi `s3:DeleteObject` sur la version concernée.

Configurer le bucket privé `literae-gallery` sur Ceph à Genève, Datacenter 4, avec `ART_S3_ENDPOINT=https://s3.gva2.infomaniak.cloud`, `ART_S3_REGION=gva2` et `ART_S3_BUCKET=literae-gallery`. Vérifier les accès au bucket avant le téléchargement du lot. [Documentation Infomaniak](https://docs.infomaniak.cloud/s3aas/)

## Préparer et envoyer l’image

1. Identifier l’exemplaire et vérifier les doublons dans Directus. Réserver l’UUID de la fiche et suivre [Créer une œuvre](../create-artwork/SKILL.md) pour les métadonnées, la notice et les règles d’attribution. [Créer l’artiste](../create-artist/SKILL.md) si nécessaire.
2. Traiter une œuvre à la fois. Depuis une URL, télécharger le niveau maximal en PNG et vérifier l’intégrité et les dimensions. Si plusieurs vues sont proposées, choisir l’image de la notice. Depuis un original local, passer son chemin à la commande `upload`. Prévoir assez de place pour le PNG, la pyramide et les deux fichiers intermédiaires non compressés de libvips.

   Utiliser exclusivement la source d’image fournie par l’utilisateur. Si le téléchargement échoue (HTTP 403, 404, 503, fichier incomplet ou autre erreur), passer directement à l’œuvre suivante. Attendre un téléchargement vérifié avant toute écriture dans Directus ou sur Ceph pour cette œuvre. À la fin du lot, lister dans le chat les œuvres dont le téléchargement a échoué, avec leur titre, l’URL fournie et le motif de l’échec.

   ```bash
   dezoomify-rs --largest --parallelism 8 --min-interval 80ms --retries 2 "$url" "$travail/original.png" &&
   node scripts/art-deep-zoom.mjs upload "$uuid" "$travail/original.png" "$travail/pyramides"
   ```

3. Utiliser libvips avec LCMS et WebP. `upload` prépare les tuiles WebP sRGB de 512 px en qualité 88 avec 1 px de recouvrement, une vignette et un aperçu. Il contrôle la grille et les empreintes et publie `image.dzi` en dernier. Sous Linux avec un proxy HTTPS, activer `NODE_USE_ENV_PROXY=1` avec les réglages et certificats existants. `ART_S3_UPLOAD_CONCURRENCY` règle les envois simultanés de 1 à 16, avec 4 par défaut. Revenir à 4 en cas de limitation persistante.
4. Vérifier le DZI, la vignette, l’aperçu et au moins une tuile du dernier niveau via le relais. Inscrire l’UUID, la source, les dimensions en pixels et la clé dans un journal local. Renseigner `artworks.deep_zoom_key` avec la clé retournée. Reprendre un transfert interrompu avec le même UUID et le même original. Libérer le PNG et les tuiles locales une fois l’envoi confirmé.

Avec une URL directe de tuile, identifier le répertoire, le dernier niveau, les dimensions et le recouvrement à partir des tuiles de bord. Un DZI local muni d’un attribut `Url` vers le répertoire public permet à Dezoomify de reconstituer l’image. Au Prado, vérifier le pas de 254 px et le recouvrement de 1 px. Retirer un paramètre de version seulement après avoir comparé les réponses.

Sous PowerShell, [publish-artwork.ps1](../../../scripts/publish-artwork.ps1) demande l’UUID et l’original, et lance la même procédure avec les identifiants Ceph locaux. Pour traiter plusieurs originaux locaux, `node scripts/art-deep-zoom.mjs batch <sources.json> <sortie>` accepte un JSON UUID → chemin absolu. Lancer un seul lot par dossier de sortie et garder `ready.json` pour reprendre une interruption.

## Recadrer une marge blanche visible

Appliquer ce contrôle lorsque l’aperçu montre une marge de numérisation. Pour une grande image, repérer le cadre sur l’aperçu, puis affiner les limites dans les bandes correspondantes du PNG original.

1. Depuis chaque bord, repérer les lignes ou colonnes contiguës composées d’au moins 99 % de pixels presque blancs. Un seuil de 245 sur chacun des canaux RGB est un point de départ pour tolérer les artefacts de compression. Chercher plusieurs lignes ou colonnes consécutives sous ce taux pour repérer le début de l’image.
2. Vérifier visuellement que la zone retirée correspond à la marge, puis extraire le rectangle avec `vips extract_area`. Comparer les aperçus et vérifier que les détails de l’œuvre sont conservés.
3. Générer toute la pyramide à partir du PNG recadré. Le DZI porte les nouvelles dimensions et libvips ajuste les tuiles de bord aux pixels restants et au recouvrement. Vérifier le DZI et une tuile du coin au dernier niveau. Pour une image déjà publiée, suivre la [procédure de remplacement](#remplacer-une-image).

## Terminer le lot

1. Après chaque lot d’ajouts, générer et appliquer un nouveau plan pour que les œuvres rejoignent les tours de leurs artistes.

   ```bash
   node scripts/rank-artworks.mjs --plan /chemin/local/selection.json
   node scripts/rank-artworks.mjs --apply /chemin/local/selection.json
   ```

   [Droits Directus, vérification du plan et restauration](../../../docs/ART-SELECTION.md#exécution)
2. Reconstruire le site et vérifier la fiche, l’aperçu et le zoom. Un cache Nginx peut servir des tuiles déjà vues pendant une panne du relais. Tester une tuile nouvelle puis, si nécessaire, le [relais depuis le VPS](../../../docs/ART-DEEP-ZOOM.md#relais-sur-almalinux).

## Remplacer une image

Conserver l’UUID de l’œuvre. Publier et vérifier la nouvelle version avant de modifier `deep_zoom_key`, puis reconstruire le site. Avant une suppression demandée, vérifier que les fiches Directus et les pages publiques ont cessé de référencer l’ancienne clé. Comparer l’UUID et l’empreinte avec l’ancienne version, énumérer les objets, puis limiter la suppression au préfixe complet `<uuid>/<ancienne-empreinte>/`. Contrôler ensuite que la nouvelle version reste accessible et que le préfixe ciblé est vide.
