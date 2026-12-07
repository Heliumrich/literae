import { findNoteBibleReferences, type NoteBibleContext } from './bible-references.ts';

export const artworkBibleContext: NoteBibleContext = {
  modernNotation: true,
  modernKings: true,
  psalms: 'vulgate',
};

const noticeBookLabels: Record<string, string> = { JHN: 'Jean', MAT: 'Matthieu', MRK: 'Marc', LUK: 'Luc' };

export function findArtworkBibleReferences(text: string) {
  return findNoteBibleReferences(text, artworkBibleContext).flatMap(ref => {
    if (!ref.book) return [];
    // A single chapter number can be ambiguous in prose.
    if (!ref.ranges.length && !ref.chapterEnd && !/(?:\(|passage\s*:)\s*$/iu.test(text.slice(0, ref.start))) return [];
    const book = noticeBookLabels[ref.book] || ref.label.replace(/ \d.*$/, '').replaceAll('.', '');
    const verses = ref.ranges.map(({ first, last }) => first === last ? String(first) : `${first}-${last}`).join(', ');
    const end = ref.chapterEnd ? `-${ref.chapterEnd}` : '';
    return [{ ...ref, label: `${book} ${ref.chapter}${end}${verses ? ':' + verses : ''}` }];
  });
}
