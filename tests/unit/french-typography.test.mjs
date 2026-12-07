import assert from 'node:assert/strict';
import test from 'node:test';
import { micromark } from 'micromark';
import { formatFrenchHtml, formatFrenchText } from '../../src/lib/french-typography.ts';

test('renders French editorial punctuation with non-breaking spaces', () => {
  const source = '« Vraiment ?! » Oui ! ; et ceci : déjà\u202f?\nBible Jean 3:16.';
  const formatted = '«\u00a0Vraiment\u00a0?!\u00a0» Oui\u00a0!\u00a0; et ceci\u00a0: déjà\u202f?\nBible Jean 3:16.';
  assert.equal(formatFrenchText(source), formatted);
  assert.equal(formatFrenchText(formatted), formatted);
});

test('renders Markdown punctuation while preserving links, attributes and code', () => {
  const html = micromark('Un [lien !](https://example.com/?a=1 "Un titre ?") ; **vraiment** ? `a ? b : c`');
  const formatted = '<p>Un <a href="https://example.com/?a=1" title="Un titre ?">lien\u00a0!</a>\u00a0; <strong>vraiment</strong>\u00a0? <code>a ? b : c</code></p>';
  assert.equal(formatFrenchHtml(html), formatted);
  assert.equal(formatFrenchHtml(formatted), formatted);
  assert.equal(formatFrenchHtml('<p>&laquo; Oui ! &raquo;</p><!-- Garder ? -->'), '<p>&laquo;\u00a0Oui\u00a0!\u00a0&raquo;</p><!-- Garder ? -->');
});
