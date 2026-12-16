import test from 'node:test';
import assert from 'node:assert/strict';
import { lifeSpan, parseDateSpan } from '../../src/lib/timeline/dates.ts';
import { belongsTo, compatibleMovements, MOVEMENTS, primaryMovement, resolveMovements } from '../../src/lib/timeline/movements.ts';
import { cardSize, chooseBin, fisheye, packLanes, pileCard } from '../../src/lib/timeline/layout.ts';
import { buildTimeline } from '../../src/lib/timeline/catalogue.ts';

const span = (start, end, approx = false) => ({ start, end, approx });

test('les dates libres des œuvres deviennent des intervalles d’années', () => {
  assert.deepEqual(parseDateSpan('1450'), span(1450, 1451));
  assert.deepEqual(parseDateSpan('Vers 1450'), span(1450, 1451, true));
  assert.deepEqual(parseDateSpan('1440-1450'), span(1440, 1451));
  assert.deepEqual(parseDateSpan('1562–1563'), span(1562, 1564));
  assert.deepEqual(parseDateSpan('1440/1450'), span(1440, 1451));
  assert.deepEqual(parseDateSpan('entre 1440 et 1450'), span(1440, 1451, true));
  assert.deepEqual(parseDateSpan('vers 1500 ou 1510'), span(1500, 1511, true));
  assert.deepEqual(parseDateSpan('années 1640'), span(1640, 1650));
  assert.deepEqual(parseDateSpan('avant 1500'), span(1490, 1501, true));
  assert.deepEqual(parseDateSpan('après 1500'), span(1500, 1511, true));
});

test('les siècles, leurs parties et les commentaires sont compris', () => {
  assert.deepEqual(parseDateSpan('XIIIe siècle'), span(1200, 1300));
  assert.deepEqual(parseDateSpan('début du XVᵉ siècle'), span(1400, 1433));
  assert.deepEqual(parseDateSpan('fin du XVIe siècle'), span(1567, 1600));
  assert.deepEqual(parseDateSpan('première moitié du XVIIe siècle'), span(1600, 1650));
  assert.deepEqual(parseDateSpan('1620 ; restauré 1890'), span(1620, 1621));
  assert.deepEqual(parseDateSpan('c. 1500 (atelier)'), span(1500, 1501, true));
  assert.equal(parseDateSpan('Date indéterminée'), null);
  assert.equal(parseDateSpan(null), null);
});

test('la vie d’un artiste se complète d’après ses œuvres', () => {
  assert.deepEqual(lifeSpan('1480', '1520', []), { start: 1480, end: 1521, label: '1480 – 1520' });
  assert.equal(lifeSpan(1480, null, [span(1500, 1501)]).estimated, 'end');
  const unknown = lifeSpan(null, null, [span(1500, 1501), span(1530, 1531)]);
  assert.equal(unknown.estimated, 'both');
  assert.equal(unknown.start, 1480);
  assert.equal(unknown.end, 1536);
});

test('les étiquettes canoniques sont toujours retenues, les alias seulement à leur époque', () => {
  assert.deepEqual(resolveMovements(['Art baroque'], span(1900, 1901)).ids, ['baroque']);
  assert.deepEqual(resolveMovements(['Baroque'], span(1900, 1901)).ids, []);
  assert.deepEqual(resolveMovements(['Baroque', 'Caravagisme'], span(1610, 1611)).ids, ['baroque', 'caravagesque']);
  assert.deepEqual(resolveMovements(['Néoclassicisme', 'Medieval', 'Art Italien'], span(1800, 1801)).ids, ['neoclassique']);
  assert.deepEqual(resolveMovements('Art néo-classique, Romantisme', null).ids, ['neoclassique', 'romantique']);
});

test('un alias partagé prend le mouvement le plus proche de la date', () => {
  assert.deepEqual(resolveMovements(['Renaissance flamande'], span(1430, 1431)).ids, ['primitifs-flamands']);
  assert.deepEqual(resolveMovements(['Renaissance flamande'], span(1560, 1561)).ids, ['renaissance-nordique']);
});

test('les mouvements forment une hiérarchie cohérente', () => {
  const ids = new Set(MOVEMENTS.map(item => item.id));
  assert.equal(ids.size, MOVEMENTS.length);
  for (const item of MOVEMENTS) {
    assert.ok(item.start < item.end, item.id);
    assert.match(item.label, /^Art /, item.id);
    if (item.parent) assert.ok(ids.has(item.parent), item.id);
  }
  assert.equal(primaryMovement(['baroque', 'caravagesque']), 'caravagesque');
  assert.equal(belongsTo('caravagesque', 'baroque'), true);
  assert.equal(belongsTo('baroque', 'caravagesque'), false);
  assert.deepEqual(compatibleMovements(['baroque', 'renaissance'], span(1620, 1621)), ['baroque']);
});

test('une œuvre sans mouvement hérite de celui de son artiste s’il convient à sa date', () => {
  const work = (slug, year, tags = [], artistName = 'Guido Reni') => ({
    slug, title: slug, year, tags, artistName, artist: { slug: 'guido-reni', name: 'Guido Reni' }, key: `${slug}/k`, epic: false,
  });
  const { works, artists } = buildTimeline([
    work('a', '1620', ['Art baroque']),
    work('b', 'Vers 1625'),
    work('c', '1625', [], 'Guido Reni*'),
    work('d', 'Date indéterminée'),
  ], [{ slug: 'guido-reni', name: 'Guido Reni', birth_year: 1575, death_year: 1642, tags: ['Art baroque'], isArtist: true }]);
  const bySlug = Object.fromEntries(works.map(item => [item.slug, item]));
  assert.deepEqual(bySlug.a.movements, ['baroque']);
  assert.deepEqual(bySlug.b.movements, ['baroque']);
  assert.equal(bySlug.b.inherited, true);
  assert.deepEqual(bySlug.c.movements, []);
  assert.equal(bySlug.d.start, undefined);
  assert.equal(artists[0].start, 1575);
  assert.deepEqual(artists[0].movements, ['baroque']);
});

test('les piles se regroupent par pas stables et les cartes restent lisibles', () => {
  assert.equal(chooseBin(1, 60), 100);
  assert.equal(chooseBin(10, 60), 10);
  assert.equal(chooseBin(0.1, 40), 200);
  // Hesitating around a threshold keeps the current bin.
  assert.equal(chooseBin(1.45, 60), 50);
  assert.equal(chooseBin(1.45, 60, 100), 100);
  assert.equal(cardSize(1, false), 54);
  assert.equal(cardSize(1000, false, 400), 120);
  assert.equal(cardSize(0.001, true), 26);
  assert.equal(pileCard(50, 200, 600), 80);
  assert.equal(pileCard(50, 40, 600), 50);
});

test('le fisheye garde ses bornes et son foyer', () => {
  assert.equal(fisheye(0, 50, 100, 3), 0);
  assert.equal(fisheye(50, 50, 100, 3), 50);
  assert.equal(fisheye(100, 50, 100, 3), 100);
  assert.ok(fisheye(60, 50, 100, 3) > 60);
  assert.equal(fisheye(60, 50, 100, 0), 60);
});

test('les couloirs ne se chevauchent jamais', () => {
  const items = [{ start: 0, end: 10 }, { start: 5, end: 15 }, { start: 10, end: 20 }, { start: 21, end: 30 }];
  const { lanes, count } = packLanes(items, 0);
  assert.deepEqual(lanes, [0, 1, 0, 0]);
  assert.equal(count, 2);
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (lanes[i] === lanes[j]) assert.ok(items[i].end <= items[j].start || items[j].end <= items[i].start);
    }
  }
});
