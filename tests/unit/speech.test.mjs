import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareSpeechInput, splitReverbSpeech, splitSpeech } from '../../src/lib/tts/text.ts';

test('normalise les majuscules et préserve la numérotation des titres', () => {
  assert.equal(prepareSpeechInput('« CHAPITRE IV. L’ÉTERNITÉ »'), '« Chapitre IV. l’éternité »');
  assert.equal(prepareSpeechInput('IV.'), 'IV.');
  assert.equal(prepareSpeechInput('LIVRE CIVIL'), 'Livre civil');
  assert.equal(prepareSpeechInput('Les Évangiles et la France'), 'Les Évangiles et la France');
});

test('applique les prononciations françaises demandées aux mots entiers', () => {
  assert.equal(prepareSpeechInput('JÉSUS-CHRIST ET SON FILS'), 'Jésus-Cri et son fisse');
  assert.equal(prepareSpeechInput('Jésus‑Christ dit à son fils : « Fils ! » Des fils, un petit-fils et des filsdefer.'),
    'Jésus-Cri dit à son fisse : « Fisse ! » Des fisse, un petit-fisse et des filsdefer.');
});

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

test('Reverb garde un verset court en un seul morceau', () => {
  const text = 'Car Dieu a tant aimé le monde, qu’Il a donné son Fils unique, afin que quiconque croit en Lui ne périsse point, mais qu’il ait la vie éternelle.';
  assert.deepEqual([...splitReverbSpeech(text)], [text]);
});

test('Reverb privilégie la fin de phrase proche de la cible', () => {
  const first = 'Il faut ' + 'toujours prier '.repeat(13) + 'avec confiance !';
  const tail = 'Ensuite, ' + 'les fidèles patientent '.repeat(2) + 'en silence. Enfin ' + 'ils veillent '.repeat(18) + 'ensemble.';
  const text = first + ' ' + tail;
  assert.deepEqual([...splitReverbSpeech(text)], [first, tail]);
});

test('une fin de phrase passe avant une virgule, même près du plafond', () => {
  const rest = ' ensuite il continue sans se presser'.repeat(12);
  for (const [repetitions, max, split] of [
    [19, 400, text => splitReverbSpeech(text)],
    [9, 240, text => splitSpeech(text)],
    [5, 160, text => splitReverbSpeech(text, 160)],
  ]) {
    const clause = 'Il ' + 'avance sans bruit '.repeat(repetitions) + 'mais attend,';
    for (const ending of [' puis revient au jardin.', ' puis revient au jardin ?', ' puis revient au jardin ! »']) {
      const first = clause + ending;
      const parts = [...split(first + rest)];
      assert.equal(parts[0], first);
      assert.ok(parts.every(part => part.length <= max));
    }
  }
});

test('Reverb se rabat sur la virgule si le prochain point dépasse le plafond', () => {
  const clause = 'Il ' + 'avance sans bruit '.repeat(20) + 'mais attend,';
  const text = clause + ' auprès de M. Dupont' + ' dans le jardin'.repeat(12) + '.';
  assert.equal([...splitReverbSpeech(text)][0], clause);
});

test('Reverb coupe une longue phrase à la ponctuation secondaire ou entre les mots', () => {
  const clause = 'On ' + 'continue '.repeat(28).trimEnd() + ';';
  const tail = 'en silence '.repeat(24) + 'longtemps.';
  assert.deepEqual([...splitReverbSpeech(clause + ' ' + tail)], [clause, tail]);
  const text = 'La méditation commence ' + 'en silence '.repeat(47) + 'puis s’achève.';
  const parts = [...splitReverbSpeech(text)];
  assert.ok(parts.length > 1);
  assert.ok(parts.every(part => part.length >= 100 && part.length <= 400));
  assert.equal(parts.join(' '), text);
});

test('Reverb constitue une réserve de six et la recharge à deux morceaux', async () => {
  const { prefetchSpeech } = await import('../../src/lib/tts/prefetch.ts');
  const controller = new AbortController();
  const synthesized = [];
  const queue = prefetchSpeech(Array.from({ length: 18 }, (_, index) => index + 1).values(), 1, controller.signal, async value => {
    synthesized.push(value);
    return value;
  }, { max: 6, refillAt: 2 });
  const flush = () => new Promise(resolve => setImmediate(resolve));
  assert.equal(await queue.take(), 1);
  await flush();
  assert.deepEqual(synthesized, [1, 2, 3, 4, 5, 6, 7]);
  for (let value = 2; value <= 4; value++) assert.equal(await queue.take(), value);
  await flush();
  assert.deepEqual(synthesized, [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(await queue.take(), 5);
  await flush();
  assert.deepEqual(synthesized, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  controller.abort();
});
