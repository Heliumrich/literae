# Couvertures et avis d’édition EPUB

## Règle éditoriale

La couverture reste une composition classique : auteur, titre, date de composition
ou de première publication, traduction le cas échéant, maison d’édition et date
de l’édition utilisée. Aucun texte de présentation du site ou du lecteur.

Un avis ajouté par nos outils se limite aux renseignements bibliographiques.
Les préfaces et avertissements historiques font partie de l’ouvrage et restent
intacts. Les attributions et licences des transcriptions restent dans les
métadonnées et les crédits de fin de volume. Une date ou un éditeur inconnu n’est
pas inventé ; les datations anciennes incertaines restent approximatives.

Pour une édition composite, l’avis nomme les éditions utilisées et précise les passages qui en proviennent.

## Deux variantes de couverture

La version téléchargeable utilise une **image JPEG baseline de 1 200 × 1 680 pixels**. Le texte,
le cadre et l’ornement sont dessinés dans l’image ; aucun rendu SVG, police intégrée,
positionnement de texte HTML ou bordure CSS n’est nécessaire sur une liseuse.
Le JPEG est déclaré comme `cover-image` dans le manifeste EPUB 3 et par la
métadonnée `cover` pour les lecteurs utilisant la convention EPUB 2.

L’édition web conserve une **composition SVG intégrée**, dimensionnée à la hauteur
du lecteur. La géométrie et les informations bibliographiques viennent du même
catalogue que le JPEG, mais le texte reste vectoriel dans le navigateur.
Le manifeste déclare la propriété `svg` sur cette page. Le JPEG des variantes
téléchargeables est compatible avec Crosspoint et KOReader.

Pour réparer uniquement la couverture d’une édition web déjà traitée, exécuter cette commande.

```bash
python scripts/restore-web-epub-cover.py source.epub web.epub --book-id UUID_DU_LIVRE
```

Cet outil ne change que le XHTML de garde et sa déclaration dans le package OPF ;
chaque autre ressource, notamment les chapitres et les notes, est comparée octet
par octet. Publier sous un nouvel UUID dans le stockage local, puis reconstruire
le site avant de supprimer le fichier précédent.

Dans la version téléchargeable, la garde conserve son chemin et présente un seul
`img` dans `.literae-cover`.

```html
<html xmlns="http://www.w3.org/1999/xhtml" lang="fr">
<head>
  <title>Confessions</title>
  <meta name="calibre:cover" content="true"/>
  <style>
    html, body { margin: 0; padding: 0; height: 100%; background: #f7f1e5; }
    .literae-cover { height: 100%; text-align: center; }
    img {
      display: block; height: 100%; width: auto;
      max-width: 100%; max-height: 100%; object-fit: contain; margin: 0 auto;
    }
  </style>
</head>
<body>
  <div class="literae-cover">
    <img src="cover-classic.jpg" alt="Aurelius Augustinus – Confessions"
         style="height:100%;width:auto;max-width:100%;margin:0 auto"/>
  </div>
</body>
</html>
```

Une seule dimension est imposée à 100 %. Crosspoint traite les deux dimensions
à 100 % comme le ratio de la fenêtre, ce qui déformerait l’image. Avec `height`
et `width:auto`, il conserve le ratio intrinsèque et limite l’image à la place
réellement disponible. Le cadre reste visible car il fait partie des pixels.
Les proportions des écrans peuvent laisser des marges autour de la composition.

Dans le lecteur web, `client.ts` reconnaît `.literae-cover` ou la métadonnée de
couverture et fixe la hauteur du document à celle du lecteur. `object-fit: contain`
conserve l’image entière en portrait et paysage. Les réglages typographiques
restent réservés aux autres pages. Éviter `100vh` dans un EPUB, où cette unité
dépend de la hauteur de l’iframe calculée par EPUB.js.

## Préparation

[prepare-epub-frontmatter.py](../scripts/prepare-epub-frontmatter.py) est une étape
finale commune, à exécuter sur les deux versions après préparation du contenu
et des notes. Son catalogue bibliographique est
[epub-frontmatter.json](../scripts/catalogs/epub-frontmatter.json).
Un nouvel ouvrage doit y recevoir une entrée vérifiée avant publication.
L’outil ne se connecte pas à Directus et n’écrase pas son entrée.

Utiliser Python, `lxml`, `Pillow` et Noto Serif Regular au chemin prévu par le
script, ou fournir la police avec `--font`. La police sert uniquement
à produire l’image, elle n’est pas intégrée à l’EPUB.

```bash
python scripts/prepare-epub-frontmatter.py source.epub final.epub \
  --book-id UUID_DU_LIVRE --kind web --report /chemin/local/rapport-couverture.json
```

Utiliser `--kind download` pour la variante liseuse. Les couvertures des cartes
Directus reprennent la même image JPEG que les EPUB.

Après publication dans Directus, reconstruire le site. Un EPUB utilise directement
l’URL de son nouvel UUID : son contenu est immuable et cet identifiant constitue
sa version. Les couvertures des cartes conservent une révision issue de leur
identifiant, de `modified_on` et de `filesize`, car elles peuvent être remplacées
en place.

## Vérification du rendu

Sur ordinateur et mobile, contrôler que la garde est visible, tient dans le
lecteur et permet de défiler jusqu’au XHTML suivant depuis une ouverture vierge.
Un JPEG décodé peut occuper une zone de taille nulle si EPUB.js applique
`max-height: 0px` avant que le corps soit mesuré. Le lecteur protège la taille
réelle des couvertures et remplit à nouveau le tampon de défilement après les avoir
dimensionnées. [Tests de couverture](../tests/e2e/epub-frontmatter.spec.ts) · [Tests de défilement](../tests/e2e/reader-cover-scroll.spec.ts)
