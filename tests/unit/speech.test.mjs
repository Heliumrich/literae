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
