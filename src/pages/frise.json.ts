import type { APIRoute } from 'astro';
import { fetchArtistsList, fileIdOf, getArtworkArtist, getArtworkTitle, getAssetURL } from '../lib/directus';
import { fetchArtworkCatalog } from '../lib/artworks-server';
import { isDoreArtwork, orderArtworks } from '../lib/artworks';
import { parsePersonTypes } from '../lib/people';
import { buildTimeline } from '../lib/timeline/catalogue';

export const prerender = true;

export const GET: APIRoute = async () => {
  const [people, artworks] = await Promise.all([fetchArtistsList(), fetchArtworkCatalog()]);
  const catalogue = buildTimeline(
    // The editorial order chooses the cover of each pile.
    orderArtworks(artworks, 'selection').map(work => ({
      slug: work.slug,
      title: getArtworkTitle(work),
      artistName: getArtworkArtist(work),
      year: work.year,
      tags: work.tags,
      key: work.media.thumb.split('/').slice(2, 4).join('/'),
      epic: isDoreArtwork(work),
      artist: work.artist,
    })),
    people.map(person => ({
      slug: person.slug,
      name: person.name,
      birth_year: person.birth_year,
      death_year: person.death_year,
      tags: person.tags,
      photo: getAssetURL(fileIdOf(person.photo), 'thumbnail'),
      short_description: person.short_description,
      isArtist: parsePersonTypes(person.type).includes('artist'),
    })),
  );
  return new Response(JSON.stringify(catalogue), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
};
