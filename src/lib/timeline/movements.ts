import { normalizeText, parseTags } from '../catalog.ts';

// Indicative dates for European art. A period frames the axis but never assigns a tag.
export const eras = [
  { name: 'Antiquité tardive', start: 200, end: 500, tone: 'slate' },
  { name: 'Moyen Âge', start: 500, end: 1500, tone: 'sage' },
  { name: 'Temps modernes', start: 1500, end: 1789, tone: 'ochre' },
  { name: 'Époque contemporaine', start: 1789, end: Infinity, tone: 'slate' },
];

export const periods = [
  { name: 'Art paléochrétien', start: 200, end: 600, lane: 0, tone: 'slate' },
  { name: 'Art byzantin', start: 330, end: 1453, lane: 2, tone: 'ochre' },
  { name: 'Haut Moyen Âge', start: 600, end: 1000, lane: 0, tone: 'sage' },
  { name: 'Art roman', start: 1000, end: 1150, lane: 0, tone: 'ochre' },
  { name: 'Gothique', start: 1150, end: 1500, lane: 0, tone: 'sage' },
  { name: 'Renaissance', start: 1400, end: 1600, lane: 1, tone: 'ochre' },
  { name: 'Maniérisme', start: 1520, end: 1610, lane: 0, tone: 'wine' },
  { name: 'Baroque', start: 1600, end: 1750, lane: 1, tone: 'wine' },
  { name: 'Classicisme', start: 1630, end: 1715, lane: 0, tone: 'slate' },
  { name: 'Rococo', start: 1715, end: 1780, lane: 0, tone: 'ochre' },
  { name: 'Néoclassicisme', start: 1750, end: 1830, lane: 1, tone: 'slate' },
  { name: 'Romantisme', start: 1790, end: 1860, lane: 0, tone: 'sage' },
  { name: 'Réalisme', start: 1840, end: 1900, lane: 1, tone: 'ochre' },
  { name: 'Symbolisme', start: 1880, end: 1910, lane: 0, tone: 'wine' },
  { name: 'Art moderne', start: 1900, end: 1960, lane: 1, tone: 'slate' },
  { name: 'Art contemporain', start: 1960, end: Infinity, lane: 1, tone: 'sage' },
];

// Canonical Directus vocabulary. Aliases are read-only compatibility with older notices.
// Schools and subjects remain available in the gallery's ordinary tag filters.
function movement(name: string, tone: string, ...aliases: string[]) {
  return { name, tone, aliases };
}

export const movements = [
  movement('Art paléochrétien', 'slate'),
  movement('Art byzantin', 'ochre'),
  movement('Art médiéval', 'sage', 'Peinture Médiévale'),
  movement('Art carolingien', 'sage'),
  movement('Art ottonien', 'sage'),
  movement('Art roman', 'ochre'),
  movement('Art gothique', 'sage', 'Gothique', 'Gothique international'),
  movement('Art de la pré-Renaissance', 'ochre', 'Pré-Renaissance'),
  movement('Art de la Renaissance', 'ochre', 'Renaissance', 'Renaissance vénitienne',
    'Renaissance florentine', 'Renaissance lombarde', 'Renaissance italienne', 'Haute Renaissance'),
  movement('Art de la Renaissance nordique', 'ochre', 'Renaissance flamande', 'Renaissance allemande',
    'Primitifs flamands', 'École du Danube', 'Romanisme'),
  movement('Art maniériste', 'wine', 'Maniérisme'),
  movement('Art caravagesque', 'wine', 'Caravagisme'),
  movement('Art baroque', 'wine', 'Baroque'),
  movement('Art classique du XVIIe siècle', 'slate', 'Classicisme'),
  movement('Art rococo', 'ochre', 'Rococo'),
  movement('Art néo-classique', 'slate', 'Néo-Classicisme', 'Néoclassicisme', 'Art néoclassique'),
  movement('Art romantique', 'sage', 'Romantisme'),
  movement('Art nazaréen', 'sage', 'Mouvement nazaréen'),
  movement('Art académique', 'slate', 'Peinture académique', 'Académisme'),
  movement('Art préraphaélite', 'sage', 'Préraphaélisme', 'Preraphaelite'),
  movement('Art victorien', 'slate'),
  movement('Art réaliste', 'ochre', 'Réalisme'),
  movement('Art impressionniste', 'ochre', 'Impressionnisme'),
  movement('Art symboliste', 'wine', 'Symbolisme'),
  movement('Art nouveau', 'sage'),
  movement('Art expressionniste', 'wine', 'Expressionnisme'),
  movement('Art moderne', 'slate'),
  movement('Art contemporain', 'sage'),
];

const byTag = new Map(movements.flatMap(({ name, aliases }) =>
  [name, ...aliases].map(tag => [normalizeText(tag), name] as const)));

export function movementNames(tags: unknown, year: number | null) {
  const names = new Set<string>();
  for (const tag of parseTags(tags)) {
    const name = byTag.get(normalizeText(tag));
    if (!name) continue;
    // Some Victorian scenes are tagged as medieval paintings because of their subject.
    if (name === 'Art médiéval' && year && year > 1550) continue;
    names.add(name);
  }
  return [...names];
}

export function matchesMovement(names: string[], filter: string) {
  return !filter || names.includes(filter)
    || (filter === 'Art de la Renaissance' && names.includes('Art de la Renaissance nordique'));
}
