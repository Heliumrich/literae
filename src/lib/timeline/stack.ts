import { span, type Placed, type WindowYears } from './model.ts';

export function position(year: number, range: WindowYears) {
  return (year - range.from + .5) / span(range);
}

export function ticks(range: WindowYears, width: number) {
  const minimum = span(range) * 64 / width;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find(n => n >= minimum) ?? 1000;
  const years: number[] = [];
  for (let year = Math.ceil(range.from / step) * step; year <= range.to; year += step) years.push(year);
  return years;
}

/** Keep the true horizontal coordinate, packing collisions downwards in editorial order. */
export function stackRows(items: Placed[], range: WindowYears, width: number, spacing: number) {
  const rows: { item: Placed; x: number; row: number }[][] = [];
  // Works from one year can only occupy successive free rows at that position.
  const nextRow = new Map<number, number>();
  for (const item of items) {
    const x = position(item.year, range) * width;
    let row = nextRow.get(item.year) ?? 0;
    while (rows[row]?.some(card => Math.abs(x - card.x) < spacing)) row++;
    nextRow.set(item.year, row + 1);
    (rows[row] ??= []).push({ item, x, row });
  }
  return rows.map(row => row.sort((a, b) => a.x - b.x));
}
