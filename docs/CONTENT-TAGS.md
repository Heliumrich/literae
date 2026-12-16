# Choisir les étiquettes du catalogue

1. En début de lot, lire le seul champ `tags` des fiches publiées dans chaque collection concernée. Pour `books`, filtrer avec `archived=false`. Dédoublonner les étiquettes et compter leur fréquence avec un parcours paginé de l’API. Réutiliser cet inventaire pendant le lot et consulter quelques fiches proches pour comparer les usages.
2. Associer les étiquettes aux caractéristiques attestées que le public peut chercher ou filtrer. Sélectionner des libellés existants dans la collection, en conservant exactement leur casse, leurs accents et leur orthographe. La recherche de variantes peut ignorer ces différences, mais le filtre du site compare les libellés exacts. Pour une variante évidente, privilégier la forme établie, comme `Musique Sacrée` ou `Jugement dernier`.
3. Créer une étiquette lorsque les libellés du catalogue ne couvrent pas une catégorie distincte qui permet de retrouver plusieurs fiches du fonds ou d’un lot prévu. Préférer un libellé court, stable et général. Les détails propres à un exemplaire, comme son titre, sa cote, ses dimensions ou l’année d’un enregistrement, figurent dans les champs dédiés ou la notice.

| Collection | Ce qui oriente le choix |
| --- | --- |
| `artworks` | Période ou mouvement, école, technique, genre, sujet ou cycle iconographique central. Exemples `Baroque`, `Art Sacré`, `Passion du Christ`. |
| `artists` | École, mouvement et genres ou techniques représentatifs de l’ensemble de son travail. Exemples `Art Italien`, `Renaissance`, `Fresque`. |
| `musical_artists` | Répertoire et période auxquels l’artiste ou l’ensemble est associé. Les activités précises se renseignent dans `types`. |
| `albums` | Répertoire, période et caractère de l’enregistrement. Exemples `Musique Chorale`, `Musique Baroque`, `Polyphonie`. Les contributions des artistes se renseignent dans les rôles de l’album. |
| `books` | Genre, domaine ou tradition auxquels appartient l’ouvrage. Exemples `Patristique`, `Exégèse`, `Vie chrétienne`. |

## Frise de la galerie

Le [vocabulaire de la frise](../src/lib/timeline/movements.ts) distingue les libellés des mouvements (premier argument de `movement`) des variantes déjà présentes dans Directus. Pour le nettoyage des tags, privilégier ces libellés communs aux œuvres et aux artistes. Les périodes historiques servent de repères de navigation indépendants.

Renseigner le style de création attesté. Un sujet médiéval peint en 1900 ne justifie pas le tag `Art médiéval`. Les tags de sujet, d’école géographique et de technique restent utiles au catalogue. La frise privilégie les mouvements de l’œuvre et, à défaut, indique ceux de l’artiste pour les œuvres sans astérisque. La seule date ne suffit jamais à attribuer un mouvement.
