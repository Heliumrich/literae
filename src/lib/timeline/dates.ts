/**
 * Lecture des datations libres du catalogue (« Vers 1450 », « 1440–1450 », « Fin du XVIᵉ siècle »…).
 * Le texte original reste affiché ; l’intervalle ne sert qu’à placer la fiche sur l’axe.
 * Les intervalles sont semi-ouverts : l’année 1548 couvre [1548, 1549).
 */
export type DateSpan = { start: number; end: number; approx: boolean };

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };

function roman(value: string) {
  let total = 0;
  for (let i = 0; i < value.length; i++) {
    const current = ROMAN[value[i]];
    const next = ROMAN[value[i + 1]] ?? 0;
    total += current < next ? -current : current;
  }
  return total;
}

/** Fractions d’un siècle ou d’une décennie désignées par un qualificatif. */
const PARTS: [RegExp, number, number][] = [
  [/premier quart/, 0, 0.25],
  [/(?:deuxieme|second) quart/, 0.25, 0.5],
  [/troisieme quart/, 0.5, 0.75],
  [/(?:dernier|quatrieme) quart/, 0.75, 1],
  [/premiere moitie/, 0, 0.5],
  [/(?:seconde|deuxieme) moitie/, 0.5, 1],
  [/debut/, 0, 1 / 3],
  [/milieu/, 1 / 3, 2 / 3],
  [/fin/, 2 / 3, 1],
];

/** Union des parties nommées devant une décennie ou un siècle (« milieu ou seconde moitié »). */
function portion(qualifier: string): [number, number] {
  let from = 1;
  let to = 0;
  let rest = qualifier;
  for (const [pattern, start, end] of PARTS) {
    if (!pattern.test(rest)) continue;
    rest = rest.replace(pattern, ' ');
    from = Math.min(from, start);
    to = Math.max(to, end);
  }
  return from > to ? [0, 1] : [from, to];
}

const QUALIFIER = '((?:(?:premier|deuxieme|second|troisieme|dernier|quatrieme) quart|(?:premiere|seconde|deuxieme) moitie|debut|milieu|fin)(?:\\s+(?:ou|et)\\s+(?:(?:premier|deuxieme|second|troisieme|dernier|quatrieme) quart|(?:premiere|seconde|deuxieme) moitie|debut|milieu|fin))*)?';

export function parseDateSpan(value: unknown): DateSpan | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? { start: value, end: value + 1, approx: false } : null;
  let text = String(value).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[‐-―]/g, '-');
  // Notes and later campaigns follow a semicolon or sit in parentheses.
  text = text.split(';', 1)[0].replace(/\([^)]*\)?/g, ' ').trim();
  if (!text) return null;

  const approx = /\b(?:vers|probablement|peut-etre|semble|environ|entre|avant|apres|partir)\b|\?|\bc\./.test(text);
  const spans: [number, number][] = [];

  // Decades: « Fin des années 1620 », « Vers les années 1570 ».
  text = text.replace(new RegExp(`${QUALIFIER}\\s*(?:des |les |dans les )?annees (\\d{3,4})`, 'g'), (_, qualifier = '', decade) => {
    const [from, to] = portion(qualifier);
    const base = Number(decade);
    spans.push([base + Math.round(from * 10), base + Math.max(1, Math.round(to * 10))]);
    return ' ';
  });

  // Centuries: « Deuxième quart du XVIᵉ siècle », « Fin du XVIᵉ ou début du XVIIᵉ siècle ».
  if (/siecle/.test(text)) {
    text = text.replace(new RegExp(`${QUALIFIER}\\s*(?:du |de la |au |le )?\\b([xvi]+)(?:e|er|eme)\\b`, 'g'), (_, qualifier = '', numeral) => {
      const century = roman(numeral);
      if (!century) return ' ';
      const [from, to] = portion(qualifier);
      const base = (century - 1) * 100;
      spans.push([base + Math.round(from * 100), base + Math.round(to * 100)]);
      return ' ';
    });
  }

  const years = [...text.matchAll(/\b(\d{3,4})\b/g)].map(match => Number(match[1]));
  if (years.length) {
    const first = Math.min(...years);
    const last = Math.max(...years) + 1;
    // « Avant 1443 » and « Après 1740 » open the interval by a decade on their side.
    const before = /\bavant\b/.test(text) && !/\bapres\b/.test(text);
    const after = /\b(?:apres|partir)\b/.test(text);
    spans.push([before ? first - 10 : first, after ? last + 10 : last]);
  }

  if (!spans.length) return null;
  return {
    start: Math.min(...spans.map(span => span[0])),
    end: Math.max(...spans.map(span => span[1])),
    approx,
  };
}

/** Milieu d’un intervalle : la position d’une fiche sur l’axe. */
export const middle = (span: { start: number; end: number }) => (span.start + span.end) / 2;

export type LifeSpan = {
  start: number;
  end: number;
  /** Bornes inconnues, complétées d’après les œuvres datées ou une durée de vie moyenne. */
  estimated?: 'start' | 'end' | 'both';
  label: string;
};

const TYPICAL_LIFE = 60;

/** Vie d’un artiste, avec repli sur ses œuvres datées si les dates manquent. */
export function lifeSpan(birth: unknown, death: unknown, works: DateSpan[]): LifeSpan | null {
  const born = parseDateSpan(emptyToNull(birth));
  const died = parseDateSpan(emptyToNull(death));
  const label = [text(birth) || '?', text(death) || '?'].join(' – ');
  if (born && died && died.end > born.start) return { start: born.start, end: died.end, label };
  if (born) return { start: born.start, end: born.start + TYPICAL_LIFE, estimated: 'end', label };
  if (died) return { start: died.end - TYPICAL_LIFE, end: died.end, estimated: 'start', label };
  if (!works.length) return null;
  const first = Math.min(...works.map(span => span.start));
  const last = Math.max(...works.map(span => span.end));
  // A career starts around twenty and covers the dated works.
  return { start: first - 20, end: Math.max(last, first + 10) + 5, estimated: 'both', label: 'Dates inconnues' };
}

function emptyToNull(value: unknown) {
  return value === '' ? null : value;
}

function text(value: unknown) {
  return value === null || value === undefined ? '' : String(value).trim();
}
