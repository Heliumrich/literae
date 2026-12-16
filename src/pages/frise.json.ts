import type { APIRoute } from 'astro';
import { fetchArtistsList, fileIdOf, getArtworkArtist, getArtworkTitle, getAssetURL } from '../lib/directus';
import { fetchArtworkCatalog } from '../lib/artworks-server';
import { isDoreArtwork, orderArtworks } from '../lib/artworks';
import { parsePersonTypes } from '../lib/people';
import { artistPosition, datePosition } from '../lib/timeline/dates';
import { movementNames } from '../lib/timeline/movements';
import type { Catalogue, Entry } from '../lib/timeline/model';

export const prerender = true;

export const GET: APIRoute = async () => {
  const [people, catalogue] = await Promise.all([fetchArtistsList(), fetchArtworkCatalog()]);
  const byArtist = new Map<string, Entry[]>();
  // Keep the editorial rank for choosing examples in crowded periods.
  const works = orderArtworks(catalogue, 'selection').map((work): Entry => {
    const year = datePosition(work.year);
    const item: Entry = {
      slug: work.slug, title: getArtworkTitle(work), artist: getArtworkArtist(work) ?? undefined,
      year, date: String(work.year || 'Sans date'), movements: movementNames(work.tags, year),
      image: work.media.thumb, epic: isDoreArtwork(work) || undefined,
    };
    const slug = work.artist?.slug;
    if (slug) {
      if (!byArtist.has(slug)) byArtist.set(slug, []);
      byArtist.get(slug)!.push(item);
    }
    return item;
  });

  const artists: Entry[] = [];
  for (const person of people) {
    if (!parsePersonTypes(person.type).includes('artist') || !person.slug) continue;
    // Collective labels in the catalogue are not individual lifespans.
    if (person.slug === 'artiste-inconnu' || /^école /i.test(person.name)) continue;
    const own = byArtist.get(person.slug) ?? [];
    const attributed = own.filter(work => !work.artist?.endsWith('*'));
    const dates = artistPosition(person.birth_year, person.death_year,
      attributed.flatMap(work => work.year === null ? [] : [work.year]));
    const movements = movementNames(person.tags, dates.year);
    for (const item of attributed) {
      if (!item.movements.length && movements.length) {
        item.movements = movements;
        item.inherited = true;
      }
    }
    artists.push({
      slug: person.slug, title: person.name, ...dates, movements, count: own.length,
      image: getAssetURL(fileIdOf(person.photo), 'thumbnail') ?? undefined,
      description: person.short_description || undefined,
    });
  }
  artists.sort((a, b) => b.count! - a.count!);
  return Response.json({ works, artists } satisfies Catalogue);
};
