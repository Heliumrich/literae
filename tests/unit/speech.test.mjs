import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitSpeech } from '../../src/lib/tts/text.ts';

test('la liseuse groupe les courtes phrases et lit le s long comme un s', () => {
  const text = 'Il eſt là ! Le voyez-vous ? Écoutez-le ; il parle à tous ceux qui sont venus sans jamais perdre patience. Il bénit chacun.';
  const chunks = [...splitSpeech(text)];
  assert.equal(chunks[0], 'Il est là ! Le voyez-vous ? Écoutez-le ; il parle à tous ceux qui sont venus sans jamais perdre patience.');
  assert.equal(chunks[1], 'Il bénit chacun.');
});

test('une phrase très longue reste entière à travers les segments bornés', () => {
  const text = 'Au commencement, ' + 'les fidèles écoutent et méditent silencieusement. '.repeat(15) + 'Puis ils prient.';
  const chunks = [...splitSpeech(text)];
  assert.ok(chunks.every(chunk => chunk.length <= 240));
  assert.equal(chunks.join(' '), text);
  const word = 'a'.repeat(601);
  assert.equal([...splitSpeech(word)].join(''), word);
});

test('le tampon lance deux synthèses dès le départ et garde l’ordre du texte', async () => {
  const { prefetchSpeech } = await import('../../src/lib/tts/prefetch.ts');
  const controller = new AbortController();
  const pending = [];
  const queue = prefetchSpeech(['premier', 'second', 'troisième'].values(), 2, controller.signal,
    (text, slot, first) => new Promise(resolve => pending.push({ text, slot, first, resolve })));
  const flush = () => new Promise(resolve => setImmediate(resolve));
  await flush();
  assert.deepEqual(pending.map(({ text, slot, first }) => [text, slot, first]), [
    ['premier', 0, true], ['second', 1, false],
  ]);
  pending[1].resolve('audio 2');
  await flush();
  assert.equal(queue.ready, false);
  assert.equal(pending[2].text, 'troisième');
  pending[0].resolve('audio 1');
  assert.equal(await queue.take(), 'audio 1');
  assert.equal(await queue.take(), 'audio 2');
  pending[2].resolve('audio 3');
  assert.equal(await queue.take(), 'audio 3');
});

test('le second worker se remet en route quand la réserve redescend à cinq morceaux', async () => {
  const { prefetchSpeech } = await import('../../src/lib/tts/prefetch.ts');
  const waiting = [];
  const queue = prefetchSpeech(Array.from({ length: 20 }, (_, index) => index).values(), 2, new AbortController().signal,
    (value, slot) => new Promise(resolve => waiting.push({ slot, resolve: () => resolve(value) })));
  const flush = () => new Promise(resolve => setImmediate(resolve));
  for (let i = 0; i < 10; i++) {
    await flush();
    waiting[i].resolve();
  }
  await flush();
  assert.equal(waiting.length, 10);
  assert.equal(await queue.take(), 0);
  await flush();
  assert.equal(waiting.length, 11);
  assert.equal(waiting[10].slot, 0);
  for (let i = 1; i < 5; i++) assert.equal(await queue.take(), i);
  await flush();
  assert.equal(waiting.length, 12);
  assert.equal(waiting[11].slot, 1);
});

test('les longs versets Reverb sont coupés aux pauses sans perdre de mots', () => {
  const text = 'Car Dieu a tant aimé le monde, qu’Il a donné son Fils unique, afin que quiconque croit en Lui ne périsse point, mais qu’il ait la vie éternelle.';
  const parts = [...splitSpeech(text, true, 85)];
  assert.ok(parts.length > 1);
  assert.ok(parts.every(part => part.length <= 85));
  assert.equal(parts.join(' '), text);
});

test('Reverb attend que la lecture consomme sa réserve de deux morceaux', async () => {
  const { prefetchSpeech } = await import('../../src/lib/tts/prefetch.ts');
  const controller = new AbortController();
  const synthesized = [];
  const queue = prefetchSpeech([1, 2, 3, 4, 5].values(), 1, controller.signal, async value => {
    synthesized.push(value);
    return value;
  }, 2);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  assert.equal(await queue.take(), 1);
  await flush();
  assert.deepEqual(synthesized, [1, 2, 3]);
  assert.equal(await queue.take(), 2);
  await flush();
  assert.deepEqual(synthesized, [1, 2, 3, 4]);
  controller.abort();
});
