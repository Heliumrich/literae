import test from 'node:test';
import assert from 'node:assert/strict';
import { findArtworkBibleReferences as refs } from '../../src/lib/reader/artwork-bible-references.ts';
import { bibleTargets } from '../../src/lib/reader/bible-concordance.ts';

test('normalise les citations des notices avec des coordonnées modernes', () => {
  for (const [input, expected] of [
    ['Jn 19, 38–42', ['Jean 19:38-42']],
    ['1 Co 12, 22–23 et Col. 3, 12', ['1 Cor 12:22-23', 'Col 3:12']],
    ['Apocalypse (1, 9 et 12, 1–6)', ['Ap 1:9', 'Ap 12:1-6']],
    ['Actes des Apôtres 12, 5–11', ['Ac 12:5-11']],
    ['(Matthieu 1–2 et Luc 1–2)', ['Matthieu 1-2', 'Luc 1-2']],
    ['I Cor., VIII, 1.', ['1 Cor 8:1']],
    ['Saint Jean, 2. – toutefois', []],
    ['1 Col 12:22-23', []],
  ]) assert.deepEqual(refs(input).map(ref => ref.label), expected, input);

  const source = 'Matthieu (1, 18–25 et 2, 13–23).';
  assert.deepEqual(refs(source).map(({ start, end }) => source.slice(start, end)), ['1, 18–25', '2, 13–23']);
});

test('ouvre les références des notices dans la numérotation de la Vulgate', () => {
  for (const [input, book, chapter] of [
    ['1 Rois 19, 1–8', '1KI', 19],
    ['Ps 91:11', 'PSA', 91],
    ['Ps 90:11 selon la Vulgate', 'PSA', 90],
    ['(Ps 86 [87], 3)', 'PSA', 86],
  ]) assert.deepEqual(bibleTargets(refs(input)[0]).map(({ book, chapter }) => [book, chapter]), [[book, chapter]]);
  assert.deepEqual(bibleTargets(refs('(Ps 86 [87], 3)')[0]), [{ book: 'PSA', chapter: 86, ranges: [{ first: 3, last: 3 }] }]);
  assert.deepEqual(bibleTargets(refs('(Exode 13–17)')[0]).map(({ chapter }) => chapter), [13, 14, 15, 16, 17]);
  assert.deepEqual(bibleTargets(refs('1 Rois 5:1-18')[0]), [{ book: '1KI', chapter: 5, ranges: [{ first: 1, last: 18 }] }]);
  assert.deepEqual(bibleTargets(refs('Matthieu 17:23-26')[0]), [{ book: 'MAT', chapter: 17, ranges: [{ first: 23, last: 26 }] }]);
});
