import type { NoteBibleContext, NoteBibleReference, VerseRange } from './bible-references';
import { bibleTargets, type BibleTarget } from './bible-concordance';

export type Verse = { chapter: number; verse: number; text: string };
type Passage = { code: string; name: string; verses: Verse[] };
export const inTarget = (verse: Verse, target: BibleTarget) => verse.chapter === target.chapter &&
  (!target.ranges.length || target.ranges.some(range => verse.verse >= range.first && verse.verse <= range.last));

export class BiblePassages {
  private controller = new AbortController();
  private cache = new Map<string, Passage>();
  private pending = new Map<string, Promise<Passage>>();

  destroy() { this.controller.abort(); this.cache.clear(); this.pending.clear(); }

  private url(target: BibleTarget, code: string, range?: VerseRange) {
    const params = new URLSearchParams({ book: target.book, chapter: String(target.chapter), translation: code });
    if (range) {
      params.set('verse', String(range.first));
      if (range.last !== range.first) params.set('verseEnd', String(range.last));
    }
    return `/api/bible/verses?${params}`;
  }

  private async fetchVerses(url: string, lowPriority: boolean): Promise<Passage> {
    const cached = this.cache.get(url);
    if (cached) return cached;
    const pending = this.pending.get(url);
    if (pending) return pending;
    const signal = this.controller.signal;
    const task = (async () => {
      const response = await fetch(url, { priority: lowPriority ? 'low' : 'auto', signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]) });
      if (!response.ok) throw new Error('Passage indisponible');
      const data = await response.json();
      const code = new URL(url, location.origin).searchParams.get('translation');
      const result = data.results?.find((result: { code: string }) => result.code === code);
      if (!Array.isArray(result?.verses) || !result.verses.length || !result.verses.every((verse: Verse) =>
        Number.isInteger(verse.verse) && typeof verse.text === 'string')) throw new Error('Passage absent de la traduction');
      const passage: Passage = { code: result.code, name: result.name, verses: result.verses.map((v: Verse) => ({ ...v, chapter: data.chapter })) };
      if (!signal.aborted) {
        this.cache.set(url, passage);
        if (this.cache.size > 40) this.cache.delete(this.cache.keys().next().value!);
      }
      return passage;
    })();
    this.pending.set(url, task);
    try { return await task; }
    finally { this.pending.delete(url); }
  }

  async load(targets: BibleTarget[], whole: boolean, context: NoteBibleContext, lowPriority = false): Promise<Passage> {
    for (const code of new Set([context.translation || 'FIL', 'FIL'])) {
      try {
        const parts = await Promise.all(targets.map(async target => {
          const chapterUrl = this.url(target, code);
          const chapter = this.cache.get(chapterUrl);
          const responses = whole || !target.ranges.length ? [await this.fetchVerses(chapterUrl, lowPriority)]
            : chapter ? [chapter] : await Promise.all(target.ranges.map(range => this.fetchVerses(this.url(target, code, range), lowPriority)));
          const verses = [...new Map(responses.flatMap(p => p.verses).filter(v => whole || inTarget(v, target)).map(v => [v.verse, v])).values()]
            .sort((a, b) => a.verse - b.verse);
          for (const range of target.ranges) for (let v = range.first; v <= range.last; v++)
            if (!verses.some(row => row.verse === v)) throw new Error('Verset absent');
          return { name: responses[0].name, verses };
        }));
        return { code, name: parts[0].name, verses: parts.flatMap(p => p.verses) };
      } catch (error) {
        if (code === 'FIL' || this.controller.signal.aborted) throw error;
      }
    }
    throw new Error('Passage indisponible');
  }

  async preload(ref: NoteBibleReference, context: NoteBibleContext, whole = false) {
    const targets = bibleTargets(ref);
    const requests = targets.reduce((count, target) => count + (whole ? 1 : Math.max(1, target.ranges.length)), 0);
    if (requests > 0 && requests <= 3) await this.load(targets, whole, context, true);
  }
}
