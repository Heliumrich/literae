// Les identifiants sont les slugs Directus normalisés (y compris « Gustave Brion »).
// L'ordre des groupes se retrouve dans chaque tour. Dans chaque groupe, les
// artistes de tête passent d'abord, puis les autres artistes sélectionnés.
export const selectionGroups = [
  ['Renaissance vénitienne', [
    'paolo-veronese', 'titien', 'tintoret', 'paris-bordone',
  ]],
  ['Renaissance florentine et Italie centrale', [
    'sandro-botticelli', 'raphael', 'fra-angelico', 'fra-bartolomeo',
    'leonard-de-vinci', 'domenico-beccafumi',
  ]],
  ['Renaissance italienne, Ferrare et Italie du Nord', [
    'benvenuto-tisi-ou-il-garofalo', 'giacomo-panizzati', 'girolamo-da-treviso',
  ]],
  ['Maniérisme et Siècle d’or espagnol', [
    'el-greco', 'diego-velazquez', 'bartolome-esteban-murillo',
    'jusepe-de-ribera', 'francisco-de-zurbaran', 'alonso-cano',
    'francisco-rizi', 'juan-de-valdes-leal',
  ]],
  ['Baroque italien et école bolonaise', [
    'caravaggio', 'guido-reni', 'annibale-carracci', 'domenichino',
    'francesco-albani', 'guercino', 'leonello-spada', 'giovanni-bilivert',
    'pietro-da-cortona', 'sassoferrato', 'valerio-castello', 'giovanni-maria-morandi',
  ]],
  ['Grand Siècle français', [
    'claude-vignon', 'nicolas-poussin', 'philippe-de-champaigne',
  ]],
  ['Baroque flamand et néerlandais', [
    'peter-paul-rubens', 'anthony-van-dyck', 'simon-de-vos', 'rembrandt',
    'jan-brueghel-lancien', 'frans-francken-ii', 'gerard-seghers', 'jacob-jordaens',
    'theodoor-rombouts', 'cornelis-schut-i', 'theodoor-van-thulden',
    'pieter-van-avont', 'peter-van-lint', 'philip-fruytiers', 'nicolaes-maes',
  ]],
  ['Venise et rococo italien', [
    'giambattista-tiepolo', 'giovanni-domenico-tiepolo', 'giovanni-antonio-pellegrini',
    'giovanni-battista-piazzetta', 'giovanni-battista-pittoni', 'corrado-giaquinto', 'francesco-zugno',
  ]],
  ['Peinture d’histoire et illustration au XIXe siècle', [
    'gustave-dore', 'william-adolphe-bouguereau', 'emile-jean-horace-vernet',
    'henri-decaisne', 'nicaise-de-keyser', 'gustave-brion', 'adolphe-leonard-de-mol',
    'wilhelm-von-kaulbach', 'antonio-ciseri', 'carl-bloch', 'ivankramskoi', 'jose-garnelo-y-alda',
  ]],
  ['Romantisme britannique et époque victorienne', [
    'john-martin', 'joseph-noel-paton', 'john-emms', 'edmund-blair-leighton',
  ]],
  ['Primitifs flamands et Renaissance septentrionale', [
    'jan-van-eyck', 'rogier-van-der-weyden', 'hieronymus-bosch', 'maitre-de-francfort',
    'maitre-de-ladoration-danvers', 'lucas-van-leyden', 'lucas-gassel', 'jan-massijs',
    'michiel-coxie-i', 'cornelis-van-cleve', 'peeter-baltens', 'chrispijn-van-den-broeck',
    'maerten-de-vos', 'jacob-de-backer', 'pieter-brueghel-le-jeune', 'abraham-bloemaert',
  ]],
  ['Renaissance allemande et premiers baroques', [
    'jan-baegert', 'albrecht-durer', 'albrecht-altdorfer', 'johann-rottenhammer', 'adam-elsheimer',
  ]],
  ['Néoclassicisme flamand', ['andries-lens']],
];

export const leadingArtists = new Set([
  'paolo-veronese', 'titien', 'tintoret', 'sandro-botticelli', 'raphael',
  'el-greco', 'diego-velazquez', 'bartolome-esteban-murillo', 'caravaggio', 'guido-reni',
  'claude-vignon', 'peter-paul-rubens', 'anthony-van-dyck', 'simon-de-vos', 'rembrandt',
  'giambattista-tiepolo', 'giovanni-domenico-tiepolo', 'gustave-dore', 'william-adolphe-bouguereau',
]);
