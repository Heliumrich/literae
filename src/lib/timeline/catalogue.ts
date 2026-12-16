import { compatibleMovements, primaryMovement, resolveMovements } from './movements.ts';
import { lifeSpan, parseDateSpan, type DateSpan } from './dates.ts';

/** Œuvre telle que la frise la reçoit dans `/frise.json`. */
export type TimelineWork = {
  slug: string;
  title: string;
  /** Slug de l’artiste, absent pour les œuvres anonymes. */
  artist?: string;
  /** Nom affiché, avec l’astérisque d’attribution du catalogue. */
  artistName?: string;
  /** Datation du catalogue, telle quelle. */
  date: string;
  start?: number;
  end?: number;
  approx?: true;
  /** Mouvements, du principal aux secondaires. */
  movements: string[];
  /** Mouvements repris de l’artiste faute de tag sur l’œuvre. */
  inherited?: true;
  /** Clé de la pyramide : vignette, aperçu et tuiles sous `/art-media/`. */
  key: string;
  /** Rang éditorial (0 = premier de la sélection). */
  rank: number;
  epic?: true;
};

export type TimelineArtist = {
  slug: string;
  name: string;
  life: string;
  start?: number;
  end?: number;
  estimated?: 'start' | 'end' | 'both';
  movements: string[];
  /** Mouvements déduits des œuvres faute de tag sur la fiche. */
  inherited?: true;
  works: number;
  photo?: string;
  description?: string;
};

export type TimelineCatalogue = { works: TimelineWork[]; artists: TimelineArtist[] };

export type WorkRow = {
  slug: string;
  title: string;
  artistName: string | null;
  year: unknown;
  tags: unknown;
  key: string;
  epic: boolean;
  artist?: { slug?: string | null } | null;
};

export type ArtistRow = {
  slug: string;
  name: string;
  birth_year: unknown;
  death_year: unknown;
  tags: unknown;
  photo?: string | null;
  short_description?: string | null;
  isArtist: boolean;
};

/** Le mouvement principal d’abord, les autres dans l’ordre des tags. */
function ordered(ids: string[]) {
  const primary = primaryMovement(ids);
  return primary ? [primary, ...ids.filter(id => id !== primary)] : [];
}

/** Libellés collectifs du catalogue qui ne désignent pas une vie. */
const COLLECTIVE = /^(?:artiste inconnu|anonyme|atelier|école|entourage|suiveur|d’après)\b/i;

/** Construit la frise à partir des œuvres (déjà dans l’ordre de la sélection) et des personnalités. */
export function buildTimeline(rows: WorkRow[], people: ArtistRow[]): TimelineCatalogue {
  const spans = new Map<string, DateSpan | null>();
  const byArtist = new Map<string, WorkRow[]>();
  for (const row of rows) {
    spans.set(row.slug, parseDateSpan(row.year));
    const slug = row.artist?.slug;
    if (slug) byArtist.set(slug, [...(byArtist.get(slug) ?? []), row]);
  }

  const artists: TimelineArtist[] = [];
  const artistMovements = new Map<string, string[]>();
  for (const person of people) {
    const own = byArtist.get(person.slug) ?? [];
    if (!person.isArtist && !own.length) continue;
    const dated = own.flatMap(row => {
      const span = spans.get(row.slug);
      // Works marked with an asterisk are uncertain attributions: they do not date a career.
      return span && !row.artistName?.endsWith('*') ? [span] : [];
    });
    const life = COLLECTIVE.test(person.name) || person.slug === 'artiste-inconnu'
      ? null
      : lifeSpan(person.birth_year, person.death_year, dated);
    const ids = ordered(resolveMovements(person.tags, life).ids);
    artistMovements.set(person.slug, ids);
    if (!life) continue;
    artists.push({
      slug: person.slug,
      name: person.name,
      life: life.label,
      start: life.start,
      end: life.end,
      ...(life.estimated ? { estimated: life.estimated } : {}),
      movements: ids,
      works: own.length,
      ...(person.photo ? { photo: person.photo } : {}),
      ...(person.short_description ? { description: person.short_description } : {}),
    });
  }

  const works = rows.map((row, rank): TimelineWork => {
    const span = spans.get(row.slug) ?? null;
    let { ids } = resolveMovements(row.tags, span);
    let inherited = false;
    if (!ids.length && row.artist?.slug && !row.artistName?.endsWith('*')) {
      ids = compatibleMovements(artistMovements.get(row.artist.slug) ?? [], span);
      inherited = ids.length > 0;
    }
    return {
      slug: row.slug,
      title: row.title,
      ...(row.artist?.slug ? { artist: row.artist.slug } : {}),
      ...(row.artistName ? { artistName: row.artistName } : {}),
      date: row.year === null || row.year === undefined ? '' : String(row.year),
      ...(span ? { start: span.start, end: span.end } : {}),
      ...(span?.approx ? { approx: true as const } : {}),
      movements: ordered(ids),
      ...(inherited ? { inherited: true as const } : {}),
      key: row.key,
      rank,
      ...(row.epic ? { epic: true as const } : {}),
    };
  });

  // Artists without a movement tag take the most frequent movement of their own works.
  for (const artist of artists) {
    if (artist.movements.length) continue;
    const counts = new Map<string, number>();
    for (const work of works) {
      if (work.artist !== artist.slug || work.inherited || !work.movements[0]) continue;
      counts.set(work.movements[0], (counts.get(work.movements[0]) ?? 0) + 1);
    }
    const best = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (best) {
      artist.movements = [best[0]];
      artist.inherited = true;
    }
  }

  return { works, artists };
}
