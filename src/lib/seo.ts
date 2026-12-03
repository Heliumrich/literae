import { decodeHTML } from 'entities';
import { micromark } from 'micromark';

const sentences = new Intl.Segmenter('fr', { granularity: 'sentence' });
const limit = 160;

function plainDescription(source: string) {
  return decodeHTML(micromark(source, { allowDangerousHtml: true })
    .replace(/<\/?(?:p|li|div|h[1-6]|ul|ol)\b[^>]*>|<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, ''))
    .replace(/(?:^|\s)WIP(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function seoDescription(description: string, fallback = '') {
  const text = plainDescription(description) || plainDescription(fallback);
  if (text.length <= limit) return text;

  let excerpt = '';
  for (const { segment } of sentences.segment(text)) {
    if ((excerpt + segment.trimEnd()).length > limit) break;
    excerpt += segment;
  }
  if (excerpt.trimEnd().length >= 85) return excerpt.trimEnd();

  const boundary = text.lastIndexOf(' ', limit - 1);
  return text.slice(0, boundary > 0 ? boundary : limit - 1).replace(/[,;:–—]+$/, '') + '…';
}
