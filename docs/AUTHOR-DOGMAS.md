# Repères doctrinaux des auteurs

Les fiches des auteurs présents dans la bibliothèque et les pages de leurs ouvrages
partagent le composant `AuthorDogmas.astro`. Les autres personnalités ne sont pas
concernées. Aucun score global n’est calculé pour un auteur.

## Renseigner les repères d’un auteur

1. Consulter les entrées actives de `dogmas` et les liaisons de l’auteur dans `artists.dogmas`. Vérifier les positions, les appartenances ou le rôle doctrinal dans des sources historiques ou ecclésiastiques. Distinguer une adhésion attestée d’une influence, d’un débat ou d’un lien de circonstance.
2. Réutiliser un repère existant lorsqu’il convient. Les repères sont partagés entre auteurs. Créer une nouvelle entrée pour une distinction substantielle, documentée et réutilisable. Indiquer le titre, une description historique en Markdown, une source dans `url`, un `grade` entier entre −10 et +10 et `archived=false`.
3. Créer une seule ligne par couple auteur–repère dans `artists_dogmas`, avec `artists_id` et `dogmas_id`. La relation se fait sur l’auteur auquel `books.author` renvoie. Vérifier après rebuild que le repère apparaît sur la fiche de l’auteur et sur celles de ses ouvrages.

Le grade porte sur le repère. De −10 à −6, le site indique un danger doctrinal majeur. De −5 à −1, il indique un point de vigilance. Zéro signale une nuance. De +1 à +5, il indique une défense de la doctrine et de +6 à +10 une défense exemplaire. « Pères de l’Église » illustre un repère positif réutilisable pour les auteurs reconnus comme tels. [Léon XIII, *Providentissimus Deus* (1893)](https://www.vatican.va/content/leo-xiii/fr/encyclicals/documents/hf_l-xiii_enc_18111893_providentissimus-deus.html)

Pour l’API, utiliser `DIRECTUS_TOKEN` avec la lecture de `dogmas` et `artists_dogmas`, la création de liaisons et, selon la tâche, la création ou la modification des repères.

## Affichage sur le site

Au build, `dogmas-server.ts` lit les relations `artists_dogmas` et développe
`dogmas_id` : `id`, `archived`, `title`, `description`, `url`, `grade`.
Seules les entrées explicitement non archivées avec un grade entier de −10 à +10
sont affichées. La description accepte Markdown ; le lien facultatif accepte HTTP(S).
Une modification dans Directus nécessite un rebuild du site.

Les grades positifs apparaissent d’abord, les points négatifs et les nuances ensuite.
Cinq SVG distinguent les bandes −10…−6, −5…−1, 0, +1…+5 et +6…+10.
Le rouge et le vert varient avec l’intensité du grade ; zéro reste ambré.
Le chiffre apparaît uniquement dans la fiche ouverte, en valeur absolue sans signe.

Les descriptions sont déjà dans le HTML. `dogmas-client.ts` améliore les popovers
natifs du navigateur : aperçu au survol avec une souris, fixation au clic,
fermeture avec Échap ou un clic extérieur. Le panneau peut être rejoint à la souris
pour lire, défiler ou suivre sa source. Le tactile utilise seulement le clic.
Aucune dépendance au lecteur EPUB, nouvelle island ou requête client n’est ajoutée.

Vérifications : `tests/unit/dogmas.test.mjs` et `tests/e2e/author-dogmas.spec.ts`.
