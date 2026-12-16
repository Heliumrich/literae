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

## Étiquettes de la frise

La frise (`/frise`) place une œuvre selon l’époque et le mouvement de sa **création**, jamais selon le sujet représenté. Elle ne lit que les étiquettes de mouvement ci-dessous, dans `artworks.tags` et `artists.tags`. Les écoles, techniques, genres et sujets restent utiles aux filtres du catalogue mais n’ont pas d’effet sur la frise. Le vocabulaire est défini dans `src/lib/timeline/movements.ts`.

- **Forme canonique** : `Art …` au singulier, majuscule au premier mot seulement (`Art baroque`, `Art médiéval`, `Art néo-classique`). Une étiquette canonique est toujours retenue, quelle que soit la date.
- **Anciennes formes** : les alias du tableau restent reconnus en attendant le renommage des fiches, mais seulement si la date de l’œuvre ou la vie de l’artiste croise la période du mouvement à 50 ans près. Un alias partagé (`Renaissance flamande`) prend le mouvement le plus proche de la date.
- **Une étiquette suffit** : le mouvement le plus précis donne la couleur et son parent est déduit (`Art caravagesque` appartient à `Art baroque`). Ajouter aussi le parent est inutile mais sans inconvénient.
- **Héritage** : une œuvre sans mouvement prend celui de son artiste s’il est compatible avec sa date, à 15 ans près. Elle apparaît avec une bordure atténuée et la mention « d’après l’artiste ». Un artiste sans mouvement prend le plus fréquent parmi ses œuvres. Les attributions incertaines (nom d’artiste suivi d’un astérisque) n’héritent pas du mouvement de l’artiste et ne servent pas à estimer sa carrière ; les noms collectifs (« Atelier », « Anonyme », « Entourage »…) ne forment pas de ligne d’artiste.
- **Couleurs** : une teinte par famille (Moyen Âge, Renaissance, Baroque et classicisme, XIXᵉ siècle, Art moderne et contemporain), déclinée en clartés pour ses mouvements. Les dates sont indicatives : elles servent à l’affichage théorique et au contrôle des alias, pas à exclure une œuvre étiquetée.

| Étiquette | Période indicative | Famille | Alias encore reconnus |
| --- | --- | --- | --- |
| `Art paléochrétien` | 200–600 | Moyen Âge | `Paléochrétien` |
| `Art byzantin` | 330–1453 | Moyen Âge | `Byzantin` |
| `Art médiéval` | 500–1450 | Moyen Âge | `Peinture Médiévale`, `Peinture médiévale` |
| `Art préroman` | 500–1000 | Moyen Âge · dans `Art médiéval` | `Art carolingien`, `Art ottonien`, `Art insulaire` |
| `Art roman` | 1000–1200 | Moyen Âge · dans `Art médiéval` |  |
| `Art gothique` | 1140–1450 | Moyen Âge · dans `Art médiéval` | `Gothique` |
| `Art gothique international` | 1370–1440 | Moyen Âge · dans `Art gothique` | `Gothique international` |
| `Art de la pré-Renaissance` | 1280–1400 | Renaissance | `Pré-Renaissance`, `Trecento` |
| `Art des primitifs flamands` | 1420–1520 | Renaissance | `Primitifs flamands`, `Renaissance flamande` |
| `Art de la Renaissance` | 1400–1600 | Renaissance | `Renaissance`, `Renaissance italienne`, `Renaissance florentine`, `Renaissance vénitienne`, `Renaissance lombarde` |
| `Art de la première Renaissance` | 1400–1490 | Renaissance · dans `Art de la Renaissance` | `Première Renaissance`, `Quattrocento` |
| `Art de la haute Renaissance` | 1490–1530 | Renaissance · dans `Art de la Renaissance` | `Haute Renaissance` |
| `Art de la Renaissance nordique` | 1480–1600 | Renaissance · dans `Art de la Renaissance` | `Renaissance nordique`, `Renaissance flamande`, `Renaissance allemande`, `École du Danube`, `Romanisme` |
| `Art maniériste` | 1520–1610 | Renaissance | `Maniérisme` |
| `Art baroque` | 1600–1750 | Baroque et classicisme | `Baroque` |
| `Art caravagesque` | 1600–1650 | Baroque et classicisme · dans `Art baroque` | `Caravagisme` |
| `Art classique` | 1595–1700 | Baroque et classicisme | `Classicisme` |
| `Art rococo` | 1720–1780 | Baroque et classicisme | `Rococo` |
| `Art néo-classique` | 1760–1830 | XIXᵉ siècle | `Néo-Classicisme`, `Néoclassicisme`, `Art néoclassique` |
| `Art romantique` | 1790–1860 | XIXᵉ siècle | `Romantisme` |
| `Art nazaréen` | 1810–1860 | XIXᵉ siècle | `Nazaréens`, `Mouvement nazaréen` |
| `Art académique` | 1830–1900 | XIXᵉ siècle | `Peinture académique`, `Académisme`, `Art pompier` |
| `Art réaliste` | 1840–1890 | XIXᵉ siècle | `Réalisme` |
| `Art préraphaélite` | 1848–1900 | XIXᵉ siècle | `Préraphaélisme`, `Préraphaélites`, `Preraphaelite` |
| `Art impressionniste` | 1865–1900 | XIXᵉ siècle | `Impressionnisme` |
| `Art symboliste` | 1870–1910 | XIXᵉ siècle | `Symbolisme` |
| `Art nouveau` | 1890–1914 | XIXᵉ siècle |  |
| `Art moderne` | 1900–1970 | Art moderne et contemporain |  |
| `Art contemporain` | 1970–… | Art moderne et contemporain |  |

Restent volontairement hors de la frise : `Medieval`, `Moyen Âge`, `Empire byzantin`, `Antiquité` et `Celtique` (sujets représentés, souvent peints au XIXᵉ siècle), `Roman` (romans littéraires), `Art Victorien` et `Grand Siècle` (périodes politiques), `Art Historique` (genre), `Chiaroscuro` (technique), et les écoles comme `Art Italien` ou `École florentine`.

### Dates

Le champ `date` des œuvres reste libre. La frise reconnaît notamment `1450`, `Vers 1450`, `1440-1450`, `1440/1450`, `entre 1440 et 1450`, `années 1640`, `début du XVᵉ siècle`, `fin du XVIᵉ siècle`, `première moitié du XVIIᵉ siècle`, `avant 1500` et `après 1500`. Ce qui suit un point-virgule ou figure entre parenthèses est ignoré. Une date approximative est signalée comme telle. Les œuvres sans date lisible (« Date indéterminée ») sont comptées dans l’aide de la frise mais n’y figurent pas.

Pour les artistes, `birth_year` et `death_year` donnent la ligne de vie. Une borne manquante est estimée d’après les œuvres datées (première œuvre moins 20 ans, dernière plus 5 ans) ou une vie de 60 ans, et s’affiche en fondu.
