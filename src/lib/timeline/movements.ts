import { normalizeText, parseTags } from '../catalog.ts';

/**
 * Vocabulaire de la frise.
 *
 * Les périodes historiques se déduisent des dates : elles servent de repères et ne sont pas des tags.
 * Les mouvements sont les tags que les œuvres et les artistes portent dans Directus (`label`).
 * Les familles regroupent les mouvements voisins sous une même teinte pour éviter l’effet arc-en-ciel.
 */

export type Era = { id: string; label: string; start: number; end: number; level: 0 | 1 };

/** Repères de l’histoire européenne. Les dates de transition restent conventionnelles. */
export const ERAS: Era[] = [
  { id: 'antiquite', label: 'Antiquité', start: -800, end: 476, level: 0 },
  { id: 'moyen-age', label: 'Moyen Âge', start: 476, end: 1492, level: 0 },
  { id: 'temps-modernes', label: 'Temps modernes', start: 1492, end: 1789, level: 0 },
  { id: 'epoque-contemporaine', label: 'Époque contemporaine', start: 1789, end: 2100, level: 0 },
  { id: 'haut-moyen-age', label: 'Haut Moyen Âge', start: 476, end: 1000, level: 1 },
  { id: 'moyen-age-central', label: 'Moyen Âge central', start: 1000, end: 1250, level: 1 },
  { id: 'bas-moyen-age', label: 'Bas Moyen Âge', start: 1250, end: 1492, level: 1 },
];

export type FamilyId = 'medieval' | 'renaissance' | 'baroque' | 'xix' | 'modern';

export type Family = { id: FamilyId; label: string; hue: number };

/** Une teinte sourde par grande époque artistique, dans l’ordre chronologique. */
export const FAMILIES: Family[] = [
  { id: 'medieval', label: 'Moyen Âge', hue: 168 },
  { id: 'renaissance', label: 'Renaissance', hue: 78 },
  { id: 'baroque', label: 'Baroque et classicisme', hue: 18 },
  { id: 'xix', label: 'XIXᵉ siècle', hue: 248 },
  { id: 'modern', label: 'Art moderne et contemporain', hue: 312 },
];

export type Movement = {
  id: string;
  /** Tag Directus canonique. */
  label: string;
  family: FamilyId;
  /** Bornes théoriques, en années. `end` est exclusif. */
  start: number;
  end: number;
  /** Mouvement englobant : filtrer sur le parent inclut ses subdivisions. */
  parent?: string;
  /** Anciens tags acceptés en lecture seule, seulement si la date de création reste compatible. */
  aliases: string[];
  description: string;
};

const PRESENT = 2030;

function movement(
  id: string, label: string, family: FamilyId, start: number, end: number,
  description: string, aliases: string[] = [], parent?: string,
): Movement {
  return { id, label, family, start, end, description, aliases, parent };
}

export const MOVEMENTS: Movement[] = [
  movement('paleochretien', 'Art paléochrétien', 'medieval', 200, 600,
    'Premiers arts chrétiens : peintures des catacombes, sarcophages sculptés et mosaïques des basiliques.',
    ['Paléochrétien']),
  movement('byzantin', 'Art byzantin', 'medieval', 330, 1453,
    'Art de l’Empire romain d’Orient : icônes, mosaïques à fond d’or et figures hiératiques.',
    ['Byzantin']),
  movement('medieval', 'Art médiéval', 'medieval', 500, 1450,
    'Ensemble de l’art du Moyen Âge occidental, à préciser par un style quand il est connu.',
    ['Peinture Médiévale', 'Peinture médiévale']),
  movement('preroman', 'Art préroman', 'medieval', 500, 1000,
    'Arts mérovingien, insulaire, carolingien et ottonien : enluminure, orfèvrerie et premières fresques.',
    ['Art carolingien', 'Art ottonien', 'Art insulaire'], 'medieval'),
  movement('roman', 'Art roman', 'medieval', 1000, 1200,
    'Églises voûtées, sculpture monumentale, fresques et enluminure des grands monastères.',
    [], 'medieval'),
  movement('gothique', 'Art gothique', 'medieval', 1140, 1450,
    'Cathédrales, vitraux et retables à fond d’or ; la peinture gagne en élégance et en naturel.',
    ['Gothique'], 'medieval'),
  movement('gothique-international', 'Art gothique international', 'medieval', 1370, 1440,
    'Style courtois commun aux cours d’Europe : Pisanello, Gentile da Fabriano, les frères de Limbourg.',
    ['Gothique international'], 'gothique'),

  movement('pre-renaissance', 'Art de la pré-Renaissance', 'renaissance', 1280, 1400,
    'Giotto, Duccio, Simone Martini : volume, espace et émotion renouvellent la peinture italienne.',
    ['Pré-Renaissance', 'Trecento']),
  movement('primitifs-flamands', 'Art des primitifs flamands', 'renaissance', 1420, 1520,
    'Van Eyck, Van der Weyden, Memling : peinture à l’huile minutieuse dans les Pays-Bas bourguignons.',
    ['Primitifs flamands', 'Renaissance flamande']),
  movement('renaissance', 'Art de la Renaissance', 'renaissance', 1400, 1600,
    'Perspective, retour à l’Antique et idéal humaniste, de Florence à toute l’Europe.',
    ['Renaissance', 'Renaissance italienne', 'Renaissance florentine', 'Renaissance vénitienne', 'Renaissance lombarde']),
  movement('premiere-renaissance', 'Art de la première Renaissance', 'renaissance', 1400, 1490,
    'Quattrocento : Masaccio, Fra Angelico, Botticelli ; la perspective donne sa dignité à la figure.',
    ['Première Renaissance', 'Quattrocento'], 'renaissance'),
  movement('haute-renaissance', 'Art de la haute Renaissance', 'renaissance', 1490, 1530,
    'Léonard, Michel-Ange, Raphaël, Giorgione et le jeune Titien : harmonie et grandeur classiques.',
    ['Haute Renaissance'], 'renaissance'),
  movement('renaissance-nordique', 'Art de la Renaissance nordique', 'renaissance', 1480, 1600,
    'Dürer, Holbein, Bruegel, l’école du Danube et les romanistes : la Renaissance au nord des Alpes.',
    ['Renaissance nordique', 'Renaissance flamande', 'Renaissance allemande', 'École du Danube', 'Romanisme'], 'renaissance'),
  movement('manierisme', 'Art maniériste', 'renaissance', 1520, 1610,
    'Après Raphaël : figures allongées, couleurs changeantes et compositions savantes, de Pontormo au Greco.',
    ['Maniérisme']),

  movement('baroque', 'Art baroque', 'baroque', 1600, 1750,
    'Mouvement, lumière et émotion au service de la Réforme catholique : Rubens, Murillo, Le Bernin.',
    ['Baroque']),
  movement('caravagesque', 'Art caravagesque', 'baroque', 1600, 1650,
    'À la suite du Caravage : clair-obscur tranché et modèles pris sur le vif.',
    ['Caravagisme'], 'baroque'),
  movement('classique', 'Art classique', 'baroque', 1595, 1700,
    'Carrache, Reni, Poussin, Le Sueur : clarté, mesure et primauté du dessin dans le sillage de Raphaël.',
    ['Classicisme']),
  movement('rococo', 'Art rococo', 'baroque', 1720, 1780,
    'Légèreté, couleurs claires et plafonds aériens : Tiepolo, les églises de Bavière, la peinture vénitienne.',
    ['Rococo']),

  movement('neoclassique', 'Art néo-classique', 'xix', 1760, 1830,
    'Retour à l’Antique, dessin net et sujets exemplaires : David, Canova, le jeune Ingres.',
    ['Néo-Classicisme', 'Néoclassicisme', 'Art néoclassique']),
  movement('romantique', 'Art romantique', 'xix', 1790, 1860,
    'Sentiment, sublime et imaginaire : Friedrich, Géricault, Delacroix, les illustrations de Gustave Doré.',
    ['Romantisme']),
  movement('nazareen', 'Art nazaréen', 'xix', 1810, 1860,
    'Peintres allemands réunis à Rome pour renouer avec Raphaël et les primitifs : Overbeck, Pforr, Veit.',
    ['Nazaréens', 'Mouvement nazaréen']),
  movement('academique', 'Art académique', 'xix', 1830, 1900,
    'Peinture des Salons : métier achevé, sujets historiques et religieux, de Delaroche à Bouguereau.',
    ['Peinture académique', 'Académisme', 'Art pompier']),
  movement('realiste', 'Art réaliste', 'xix', 1840, 1890,
    'Peindre le monde tel qu’il est, la vie paysanne et ouvrière : Courbet, Millet, Menzel.',
    ['Réalisme']),
  movement('preraphaelite', 'Art préraphaélite', 'xix', 1848, 1900,
    'Confrérie anglaise inspirée des primitifs italiens : couleurs pures et précision, Hunt, Rossetti, Millais.',
    ['Préraphaélisme', 'Préraphaélites', 'Preraphaelite']),
  movement('impressionniste', 'Art impressionniste', 'xix', 1865, 1900,
    'Lumière et touche fragmentée, peinture en plein air : Monet, Renoir, Pissarro.',
    ['Impressionnisme']),
  movement('symboliste', 'Art symboliste', 'xix', 1870, 1910,
    'Rêve, mystère et idée : Gustave Moreau, Puvis de Chavannes, Maurice Denis.',
    ['Symbolisme']),
  movement('art-nouveau', 'Art nouveau', 'xix', 1890, 1914,
    'Lignes courbes et ornement végétal, des arts décoratifs à la peinture : Mucha, Klimt.'),

  movement('moderne', 'Art moderne', 'modern', 1900, 1970,
    'Ruptures du XXᵉ siècle et renouveau de l’art sacré : Rouault, Maurice Denis, Chagall.'),
  movement('contemporain', 'Art contemporain', 'modern', 1970, PRESENT,
    'Création depuis les années 1970.'),
];

export const MOVEMENT_BY_ID = new Map(MOVEMENTS.map(item => [item.id, item]));
export const FAMILY_BY_ID = new Map(FAMILIES.map(item => [item.id, item]));

const canonical = new Map(MOVEMENTS.map(item => [normalizeText(item.label), item.id]));
const legacy = new Map<string, string[]>();
for (const item of MOVEMENTS) {
  for (const alias of item.aliases) {
    const key = normalizeText(alias);
    legacy.set(key, [...(legacy.get(key) ?? []), item.id]);
  }
}

/** Ancêtres d’un mouvement, du plus proche au plus large. */
export function ancestors(id: string): string[] {
  const chain: string[] = [];
  for (let parent = MOVEMENT_BY_ID.get(id)?.parent; parent; parent = MOVEMENT_BY_ID.get(parent)?.parent) {
    chain.push(parent);
  }
  return chain;
}

/** Vrai si `id` est `filter` ou l’une de ses subdivisions. */
export function belongsTo(id: string, filter: string) {
  return id === filter || ancestors(id).includes(filter);
}

/** Marge tolérée autour des bornes théoriques pour reprendre un ancien tag. */
export const LEGACY_MARGIN = 50;

function overlaps(item: Movement, span: { start: number; end: number } | null, margin: number) {
  return !span || (span.start < item.end + margin && span.end > item.start - margin);
}

export type MovementMatch = { ids: string[]; legacy: string[] };

/**
 * Mouvements d’une fiche à partir de ses tags.
 * Les tags canoniques sont repris tels quels. Un ancien tag n’est repris que si la période
 * de création recoupe le mouvement : « Peinture Médiévale » sur un tableau de 1900 désigne un sujet.
 */
export function resolveMovements(tags: unknown, span: { start: number; end: number } | null): MovementMatch {
  const ids: string[] = [];
  const used: string[] = [];
  for (const tag of parseTags(tags)) {
    const key = normalizeText(tag);
    const exact = canonical.get(key);
    if (exact) {
      ids.push(exact);
      continue;
    }
    const candidates = (legacy.get(key) ?? []).map(id => MOVEMENT_BY_ID.get(id)!);
    // An ambiguous legacy tag keeps the candidate that best matches the date.
    const match = candidates
      .filter(item => overlaps(item, span, LEGACY_MARGIN))
      .sort((a, b) => distance(a, span) - distance(b, span))[0];
    if (match) {
      ids.push(match.id);
      used.push(tag);
    }
  }
  return { ids: [...new Set(ids)], legacy: [...new Set(used)] };
}

function distance(item: Movement, span: { start: number; end: number } | null) {
  if (!span) return 0;
  const middle = (span.start + span.end) / 2;
  if (middle < item.start) return item.start - middle;
  if (middle > item.end) return middle - item.end;
  return 0;
}

/** Garde les mouvements compatibles avec une date, pour les œuvres qui héritent de leur artiste. */
export function compatibleMovements(ids: string[], span: { start: number; end: number } | null) {
  if (!span) return ids;
  const kept = ids.filter(id => overlaps(MOVEMENT_BY_ID.get(id)!, span, 15));
  return kept.length ? kept : [];
}

/** Mouvement principal : le plus précis, dans l’ordre des tags. */
export function primaryMovement(ids: string[]): string | undefined {
  return ids.find(id => !ids.some(other => other !== id && ancestors(other).includes(id))) ?? ids[0];
}

/** Libellés reconnus, pour documenter et tester le vocabulaire. */
export function movementTags() {
  return MOVEMENTS.map(({ label, aliases }) => ({ label, aliases }));
}

/* Couleurs ------------------------------------------------------------------------------------ */

export type Rgb = [number, number, number];

/** Conversion OKLCH → sRGB (0–1), suffisante pour une palette fixe. */
export function oklch(l: number, c: number, h: number): Rgb {
  const angle = (h * Math.PI) / 180;
  const a = c * Math.cos(angle);
  const b = c * Math.sin(angle);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  return linear.map(value => {
    const v = Math.min(1, Math.max(0, value));
    return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  }) as Rgb;
}

export function rgbCss([r, g, b]: Rgb, alpha = 1) {
  const channel = (value: number) => Math.round(value * 255);
  return alpha === 1
    ? `rgb(${channel(r)} ${channel(g)} ${channel(b)})`
    : `rgb(${channel(r)} ${channel(g)} ${channel(b)} / ${alpha})`;
}

/**
 * Teinte d’un mouvement : la famille fixe la couleur, la position dans la famille ne varie
 * que la clarté et légèrement la teinte. Les mouvements voisins restent ainsi distincts sans arc-en-ciel.
 */
export function movementColor(id: string, theme: 'light' | 'dark'): Rgb {
  const item = MOVEMENT_BY_ID.get(id);
  if (!item) return theme === 'dark' ? [0.55, 0.52, 0.48] : [0.52, 0.48, 0.43];
  const family = FAMILY_BY_ID.get(item.family)!;
  const siblings = MOVEMENTS.filter(other => other.family === item.family);
  const rank = siblings.indexOf(item);
  const spread = siblings.length > 1 ? rank / (siblings.length - 1) - 0.5 : 0;
  const lightness = (theme === 'dark' ? 0.72 : 0.53) + spread * (theme === 'dark' ? 0.12 : 0.14);
  return oklch(lightness, theme === 'dark' ? 0.105 : 0.11, family.hue + spread * 26);
}

export function familyColor(id: FamilyId, theme: 'light' | 'dark'): Rgb {
  const family = FAMILY_BY_ID.get(id)!;
  return oklch(theme === 'dark' ? 0.7 : 0.55, theme === 'dark' ? 0.09 : 0.1, family.hue);
}
