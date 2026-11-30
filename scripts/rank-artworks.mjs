import { readFile, writeFile } from 'node:fs/promises';
import { deepZoomKeyPattern } from './art-media-paths.mjs';
import { leadingArtists, selectionGroups } from './art-selection-groups.mjs';
import { firstRoundPicks } from './art-selection-first-round.mjs';

const artworkFields = 'id,artist,slug,sort,status,deep_zoom_key,date_created,title_french,title_original,title_english';
const artistFields = 'id,slug,name,birth_year,death_year,tags';
const pageSize = 100;

const slugKey = (text = '') => text.normalize('NFD').replace(/\p{Diacritic}/gu, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const byText = (a, b) => a.localeCompare(b, 'fr');
const isRank = (value) => value === null || (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647);

function directusClient() {
  const url = new URL(process.env.DIRECTUS_URL || 'https://api.literae.ch');
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('DIRECTUS_URL doit être une URL HTTPS sans identifiant, paramètres ni fragment.');
  }

  const token = process.env.DIRECTUS_TOKEN;
  if (!token) throw new Error('Renseignez DIRECTUS_TOKEN dans l’environnement.');
  const base = url.href.replace(/\/$/, '');

  async function request(collection, query, updates) {
    const response = await fetch(`${base}/items/${collection}?${new URLSearchParams(query)}`, {
      method: updates ? 'PATCH' : 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(updates && { 'Content-Type': 'application/json' }),
      },
      body: updates && JSON.stringify(updates),
      redirect: 'error',
      signal: AbortSignal.timeout(updates ? 180_000 : 30_000),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      const code = body.errors?.[0]?.extensions?.code;
      throw new Error(`${updates ? 'PATCH' : 'GET'} ${collection} → HTTP ${response.status}${code ? ` (${code})` : ''}`);
    }
    if (updates) return;
    const { data } = await response.json();
    if (!Array.isArray(data)) throw new Error(`Réponse Directus inattendue pour ${collection}.`);
    return data;
  }

  async function readAll(collection, fields) {
    const rows = new Map();
    while (true) {
      const page = await request(collection, { fields, sort: 'id', limit: pageSize, offset: rows.size });
      if (!page.length) return [...rows.values()];
      for (const row of page) {
        if (!row.id || rows.has(row.id)) {
          throw new Error(`Pagination incohérente pour ${collection}. Relancez la lecture.`);
        }
        rows.set(row.id, row);
      }
    }
  }

  return {
    base,
    readArtworks: (fields = artworkFields) => readAll('artworks', fields),
    readArtists: () => readAll('artists', artistFields),
    updateRanks: (rows) => request('artworks', { fields: 'id,sort' }, rows),
  };
}

function validateArtworkRanks(artworks) {
  if (!artworks.length || artworks.some(({ sort }) => !isRank(sort))) {
    throw new Error('Inventaire vide ou champ artworks.sort absent ou invalide.');
  }
}

function compareWorks(a, b) {
  return (a.sort ?? Infinity) - (b.sort ?? Infinity)
    || byText(a.date_created || '', b.date_created || '') || byText(a.id, b.id);
}

const movementTags = [
  'préraphaélisme', 'art victorien', 'rococo', 'néo-classicisme',
  'caravagisme', 'baroque', 'grand siècle', 'classicisme',
  'maniérisme', 'renaissance', 'peinture médiévale',
  'romantisme', 'réalisme', 'symbolisme',
];

function groupOtherArtist(artist) {
  const tags = (artist.tags || []).map(slugKey);
  const birth = Number(artist.birth_year) || undefined;
  const death = Number.parseInt(artist.death_year, 10) || undefined;
  const year = birth ?? (death ? death - 60 : undefined);
  const movement = movementTags.find(tag => tags.some(value => value.startsWith(slugKey(tag))));
  const period = year ? `Vers ${Math.floor(year / 50) * 50}` : 'Époque inconnue';
  return { group: movement || period, year: year ?? Infinity };
}

function applyFirstRoundPicks(slots, listed) {
  for (const [slug, picks] of Object.entries(firstRoundPicks)) {
    const artist = listed.get(slug);
    if (!artist) throw new Error(`Artiste sélectionné introuvable dans le catalogue : ${slug}.`);
    const artistSlots = slots.filter(slot => slot.artist === artist);
    const firstRound = artistSlots.filter(slot => slot.round === 1);
    if (picks.length > firstRound.length || new Set(picks).size !== picks.length) {
      throw new Error(`Choix du premier tour en double ou trop nombreux pour ${slug}.`);
    }
    for (const [index, workSlug] of picks.entries()) {
      const source = artistSlots.find(slot => slot.work.slug === workSlug);
      if (!source) throw new Error(`Œuvre visible introuvable pour ${slug} : ${workSlug}.`);
      const target = firstRound[index];
      [target.work, source.work] = [source.work, target.work];
    }
  }
}

function createPlan(base, artworks, artists) {
  validateArtworkRanks(artworks);
  const catalog = new Map();
  const hidden = [];
  for (const work of artworks.sort(compareWorks)) {
    if (work.status === 'published' && deepZoomKeyPattern.test(work.deep_zoom_key || '')) {
      if (!catalog.has(work.artist)) catalog.set(work.artist, []);
      catalog.get(work.artist).push(work);
    } else {
      hidden.push(work);
    }
  }
  if (!catalog.size) throw new Error('Aucune œuvre visible dans le catalogue.');

  const artistsById = new Map(artists.map(artist => [artist.id, artist]));
  const curated = new Map(selectionGroups.flatMap(([group, slugs]) => slugs.map(slug => [slug, group])));
  const listed = new Map();
  const others = [];

  for (const [artistId, works] of catalog) {
    const artist = artistsById.get(artistId);
    if (artistId && !artist) throw new Error(`Artiste introuvable ou non lisible pour ${works[0].slug}.`);
    const name = artist?.name || 'Sans attribution';
    const slug = slugKey(artist?.slug || name);
    if (curated.has(slug)) {
      if (listed.has(slug)) throw new Error(`Plusieurs artistes correspondent au slug ${slug}.`);
      const tier = leadingArtists.has(slug) ? 'tête' : 'sélection';
      listed.set(slug, { name, group: curated.get(slug), tier, works });
    } else {
      others.push({ name, ...groupOtherArtist(artist || {}), tier: 'autres', works });
    }
  }
  const selected = [...curated.keys()].map(slug => listed.get(slug)).filter(Boolean);
  const roster = [
    ...selected.filter(artist => artist.tier === 'tête'),
    ...selected.filter(artist => artist.tier === 'sélection'),
    ...others.sort((a, b) => byText(a.group, b.group) || a.year - b.year || byText(a.name, b.name)),
  ];

  const slots = [];
  let active = roster;
  for (let round = 1; active.length; round++) {
    for (const artist of active) {
      const quota = artist.tier === 'autres' ? 1 : round === 1 ? 2 : 4;
      for (const work of artist.works.splice(0, quota)) slots.push({ work, round, artist });
    }
    active = active.filter(artist => artist.works.length);
  }
  applyFirstRoundPicks(slots, listed);

  for (const work of hidden) {
    const name = artistsById.get(work.artist)?.name ?? 'Sans attribution';
    slots.push({ work, round: null, artist: { name, group: '', tier: 'hors catalogue' } });
  }
  const rows = slots.map(({ work, round, artist }, index) => ({
    id: work.id,
    before: work.sort,
    after: index + 1,
    round,
    group: artist.group,
    tier: artist.tier,
    artist: artist.name,
    slug: work.slug || '',
    title: work.title_french || work.title_original || work.title_english || work.slug || work.id,
  }));
  return {
    version: 1, base, createdAt: new Date().toISOString(),
    missing: [...curated.keys()].filter(slug => !listed.has(slug)),
    rows,
  };
}

function showPlan(plan) {
  const visible = plan.rows.filter(row => row.round !== null);
  const changes = plan.rows.filter(row => row.before !== row.after);
  const leaders = new Set(visible.filter(row => row.tier === 'tête').map(row => row.artist));
  console.log(`${visible.length} œuvres visibles, ${plan.rows.length - visible.length} hors catalogue, ${changes.length} rangs à modifier.`);
  console.log(`${leaders.size} artistes de tête présents.`);
  if (plan.missing.length) console.log(`Sélection sans œuvre visible ou slug introuvable : ${plan.missing.join(', ')}`);
  console.log('Aperçu des 40 premiers rangs :');
  for (const row of visible.slice(0, 40)) {
    console.log(`${String(row.after).padStart(2)}  ${row.artist} — ${row.title}`);
  }
}

function checkPlan(plan, base) {
  const rows = plan?.rows;
  if (plan?.version !== 1 || plan.base !== base || !Array.isArray(rows) || !rows.length
    || rows.some((row, index) => typeof row?.id !== 'string' || !row.id || !isRank(row.before) || row.after !== index + 1)
    || new Set(rows.map(row => row.id)).size !== rows.length) {
    throw new Error('Plan invalide ou créé pour une autre instance Directus.');
  }
}

function ranksMatch(current, desired, field) {
  if (current.length !== desired.length) return false;
  const ranks = new Map(current.map(row => [row.id, row.sort]));
  return desired.every(row => ranks.get(row.id) === row[field]);
}

async function applyPlan(client, plan, mode) {
  checkPlan(plan, client.base);
  const restoring = mode === '--restore';
  const to = restoring ? 'before' : 'after';
  const from = restoring ? 'after' : 'before';
  const current = await client.readArtworks(restoring ? 'id,sort' : artworkFields);
  validateArtworkRanks(current);
  if (ranksMatch(current, plan.rows, to)) {
    console.log('Les rangs Directus correspondent déjà au résultat demandé.');
    return;
  }
  if (!ranksMatch(current, plan.rows, from)) {
    throw new Error('L’inventaire ou les rangs ont changé depuis ce plan. Aucune écriture effectuée.');
  }
  if (!restoring) {
    const fresh = createPlan(client.base, current, await client.readArtists());
    if (fresh.rows.some((row, index) => row.id !== plan.rows[index].id)) {
      throw new Error('Le classement a changé depuis ce plan. Générez un nouvel aperçu.');
    }
  }
  const updates = plan.rows
    .filter(row => row[from] !== row[to])
    .map(row => ({ id: row.id, sort: row[to] }));
  let writeError;
  try {
    await client.updateRanks(updates);
  } catch (error) {
    writeError = error;
  }

  // Même derrière un proxy qui expire, le serveur peut avoir terminé la transaction.
  let written;
  try {
    written = await client.readArtworks('id,sort');
  } catch (error) {
    throw new Error(`Écriture non confirmée. Relancez la même commande pour vérifier les rangs. ${error.message}`);
  }
  if (!ranksMatch(written, plan.rows, to)) {
    throw new Error(`Rangs attendus non confirmés dans Directus.${writeError ? ` ${writeError.message}` : ''}`);
  }
  console.log(`${updates.length} rangs ${restoring ? 'restaurés' : 'mis à jour'} et vérifiés dans Directus.`);
}

async function main([mode, file, ...extra]) {
  if (!mode || mode === '--help') {
    console.log('node scripts/rank-artworks.mjs --plan <fichier.json> | --apply <fichier.json> | --restore <fichier.json>');
    return;
  }
  if (!file || extra.length || !['--plan', '--apply', '--restore'].includes(mode)) {
    throw new Error('Utilisez --help pour afficher les commandes.');
  }
  const client = directusClient();
  if (mode === '--plan') {
    const [artworks, artists] = await Promise.all([client.readArtworks(), client.readArtists()]);
    const plan = createPlan(client.base, artworks, artists);
    await writeFile(file, `${JSON.stringify(plan, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    showPlan(plan);
  } else {
    await applyPlan(client, JSON.parse(await readFile(file, 'utf8')), mode);
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
