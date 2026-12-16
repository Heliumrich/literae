export type Mode = 'works' | 'artists';

export interface Entry {
  slug: string;
  title: string;
  date: string;
  year: number | null;
  movements: string[];
  life?: [number, number];
  image?: string;
  // Works
  artist?: string;
  inherited?: boolean;
  epic?: boolean;
  // Artists
  count?: number;
  description?: string;
}

export type Catalogue = Record<Mode, Entry[]>;
export type Placed = Entry & { year: number };
export const placed = (item: Entry): item is Placed => item.year !== null;
export function yearLabel(item: Placed) {
  return item.date.startsWith(String(item.year)) ? String(item.year) : '≈ ' + item.year;
}

export const href = (item: Entry) => (item.count === undefined ? '/oeuvres/' : '/personnalites/') + item.slug;

export function lightbox(item: Entry) {
  const base = item.image?.replace(/thumb\.webp$/, '');
  return { alt: item.title, href: href(item), epic: item.epic, preview: base + 'preview.webp', dzi: base + 'image.dzi' };
}

// All windows include the first and last labelled years.
export interface WindowYears { from: number; to: number }
export const span = (range: WindowYears) => range.to - range.from + 1;
export const contains = (range: WindowYears, year: number) => year >= range.from && year <= range.to;
export const label = ({ from, to }: WindowYears) => from === to ? String(from) : from + ' – ' + to;

export function bounds(items: Placed[]): WindowYears {
  if (!items.length) return { from: 1300, to: 1999 };
  const years = items.map(item => item.year);
  return { from: Math.floor(Math.min(...years) / 100) * 100, to: Math.floor(Math.max(...years) / 100) * 100 + 99 };
}

export function clampWindow(domain: WindowYears, start: number, length: number): WindowYears {
  const size = Math.max(1, Math.min(span(domain), Math.round(length)));
  const from = Math.max(domain.from, Math.min(domain.to - size + 1, Math.round(start)));
  return { from, to: from + size - 1 };
}

export function zoom(domain: WindowYears, range: WindowYears, factor: number, anchor = 0.5) {
  const size = Math.round(span(range) * factor);
  return clampWindow(domain, range.from + (span(range) - size) * anchor, size);
}

export function groupYears(items: Placed[], range: WindowYears, columns: number) {
  const size = span(range);
  const count = Math.min(size, Math.max(1, columns));
  const groups = Array.from({ length: count }, (_, i) => ({
    from: range.from + Math.ceil(size * i / count),
    to: range.from + Math.ceil(size * (i + 1) / count) - 1,
    items: [] as Placed[],
  }));
  for (const item of items) {
    if (contains(range, item.year)) groups[Math.floor((item.year - range.from) * count / size)].items.push(item);
  }
  return groups;
}

// Prefer century, half-century and decade boundaries. Merge narrow edge fragments
// so every interval has room for both its date and a touch target.
export function intervals(items: Placed[], range: WindowYears, capacity: number) {
  const ideal = span(range) / capacity;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find(n => n >= ideal * .85) ?? Math.ceil(ideal);
  const groups: (WindowYears & { items: Placed[] })[] = [];
  for (let from = range.from; from <= range.to;) {
    let to = Math.floor(from / step) * step + step - 1;
    if (to - from + 1 < ideal * .68) to += step;
    if (range.to - to < ideal * .68) to = range.to;
    groups.push({ from, to, items: [] });
    from = to + 1;
  }
  for (const item of items) groups.find(group => contains(group, item.year))?.items.push(item);
  return groups;
}
