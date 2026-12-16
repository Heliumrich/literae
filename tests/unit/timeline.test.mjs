import test from 'node:test';
import assert from 'node:assert/strict';
import { datePosition, artistPosition } from '../../src/lib/timeline/dates.ts';
import { movementNames, matchesMovement } from '../../src/lib/timeline/movements.ts';
import { position, stackRows, ticks } from '../../src/lib/timeline/stack.ts';
import { bounds, clampWindow, groupYears, intervals, span, zoom } from '../../src/lib/timeline/model.ts';

test('dates de création, fourchettes et campagnes secondaires', () => {
  for (const [text, expected] of [
    [1450, 1450], ['Vers 1450', 1450], ['entre 1440 et 1450', 1445],
    ['1440-1450', 1445], ['Probablement vers 1440–1450', 1445],
    ['1866 (publication)', 1866], ['1609 ; agrandie en 1628–1629', 1609],
    ['1862–1865 (publication : 1866)', 1864], ['Avant 1443', 1443],
    ['Probablement après 1512', 1512], ['Début des années 1620', 1621],
    ['Fin des années 1550', 1558], ['XIVe siècle', 1350], ['XVIIIᵉ siècle', 1750],
    ['Seconde moitié du XVIIe siècle', 1675], ['Deuxième quart du XVIe siècle', 1538],
    ['Fin du XVIᵉ ou début du XVIIᵉ siècle', 1600], ['Probablement XVIIIe ou XIXe siècle', 1800],
    ['Date indéterminée', null], ['Date non précisée', null], [null, null], ['', null],
  ]) assert.equal(datePosition(text), expected, String(text));
});

test('la vie documentée prime et les œuvres ne se substituent pas aux dates de vie', () => {
  assert.deepEqual(artistPosition(1577, '1640', [1630]), {
    year: 1609, date: '1577 – 1640', life: [1577, 1640],
  });
  assert.equal(artistPosition(null, 'Vers 1542', [1520]).year, 1542);
  assert.equal(artistPosition(1577, null, []).year, 1577);
  const inferred = artistPosition(null, null, [1671, 1641, 1655]);
  assert.equal(inferred.year, 1656);
  assert.match(inferred.date, /œuvres datées/);
  assert.equal(artistPosition(null, null, []).year, null);
});

test('le mouvement est explicite, sans confusion entre création et sujet', () => {
  assert.deepEqual(movementNames(['Antiquité', 'Moyen Âge', 'Medieval', 'Empire byzantin', 'Croisades'], 1450), []);
  assert.deepEqual(movementNames(['Romantisme', 'Peinture Médiévale'], 1900), ['Art romantique']);
  assert.deepEqual(movementNames(['Art médiéval'], 1400), ['Art médiéval']);
  assert.deepEqual(movementNames(['Art baroque', 'Baroque'], 1640), ['Art baroque']);
  assert.deepEqual(movementNames(['Néo-Classicisme', 'Art néoclassique'], 1800), ['Art néo-classique']);
  assert.deepEqual(movementNames('Preraphaelite, Art Victorien', 1853), ['Art préraphaélite', 'Art victorien']);
  assert.ok(matchesMovement(movementNames(['Renaissance flamande'], 1450), 'Art de la Renaissance'));
  assert.deepEqual(movementNames(null, 1650), []);
});

test('le zoom conserve le point visé et respecte les bornes du catalogue', () => {
  const domain = bounds([{ year: 1350 }, { year: 1964 }]);
  assert.deepEqual(domain, { from: 1300, to: 1999 });
  assert.deepEqual(zoom(domain, domain, .5, .2), { from: 1370, to: 1719 });
  assert.deepEqual(zoom(domain, domain, 2), domain);
  assert.deepEqual(clampWindow(domain, 1950, 200), { from: 1800, to: 1999 });
  assert.equal(span(zoom(domain, domain, .0001)), 1);
});

test('aucune perte ou duplication sur les bords, y compris une année à 240 gravures', () => {
  const items = Array.from({ length: 700 }, (_, i) => ({ year: 1300 + i }));
  for (let i = 0; i < 240; i++) items.push({ year: 1866 });
  for (const from of [1300, 1483, 1866]) {
    for (const size of [1, 2, 5, 21, 83, 121, 325, 700]) {
      const range = { from, to: from + size - 1 };
      const expected = items.filter(i => i.year >= from && i.year <= range.to);
      for (const capacity of [3, 4, 8, 13]) {
        for (const split of [groupYears, intervals]) {
          const groups = split(items, range, capacity);
          assert.equal(groups[0].from, from);
          assert.equal(groups.at(-1).to, range.to);
          assert.equal(groups.reduce((sum, group) => sum + span(group), 0), size);
          assert.equal(groups.flatMap(g => g.items).length, expected.length);
          assert.ok(groups.every(g => g.items.every(i => i.year >= g.from && i.year <= g.to)));
        }
      }
    }
  }
});

test('la vue linéaire préserve les distances et empile les collisions sans décaler les dates', () => {
  const range = { from: 1500, to: 1899 };
  const items = [1500, 1510, 1600, 1800, 1866, 1866, 1866].map(year => ({ year }));
  const rows = stackRows(items, range, 800, 90);
  assert.equal(rows.flat().length, items.length);
  for (const row of rows) {
    for (const [i, card] of row.entries()) {
      assert.ok(Math.abs(card.x - ((card.item.year - 1500) * 2 + 1)) < 1e-9);
      if (i) assert.ok(card.x - row[i - 1].x >= 90);
    }
  }
  assert.equal(new Set(rows.flat().filter(card => card.item.year === 1866).map(c => c.row)).size, 3);
  assert.equal(position(1866, { from: 1866, to: 1866 }), .5);
  assert.deepEqual(ticks({ from: 1866, to: 1866 }, 400), [1866]);
});
