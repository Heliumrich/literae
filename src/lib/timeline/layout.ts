/** Pure geometry of the timeline: no DOM, no WebGL, so it can be tested on its own. */

/** Widths of the time bins that gather nearby works into piles, in years. */
export const BINS = [1, 2, 5, 10, 20, 25, 50, 100, 200];

/**
 * Nominal card size in CSS pixels for a zoom level: grows with the zoom, much slower than time,
 * and never takes more than a third of the plot height.
 */
export function cardSize(pxPerYear: number, compact: boolean, plotHeight = 600) {
  const size = 54 * Math.cbrt(Math.max(pxPerYear, 0.01)) * (compact ? 0.8 : 1);
  const largest = Math.min(compact ? 150 : 210, plotHeight * 0.3);
  return Math.min(largest, Math.max(compact ? 26 : 30, size));
}

/** Cards fill the room their bin leaves them, up to 1.6 times the nominal size. */
export function pileCard(nominal: number, binPx: number, plotHeight: number) {
  return Math.max(nominal, Math.min(binPx / 1.14, nominal * 1.6, plotHeight * 0.3));
}

/**
 * Smallest bin whose width leaves room for a card and a gap. Keeps the previous bin while it still
 * fits, so a zoom that hesitates around a threshold does not shuffle the piles back and forth.
 */
export function chooseBin(pxPerYear: number, card: number, previous?: number) {
  const fits = (bin: number, room: number) => bin * pxPerYear >= card * room;
  if (previous && fits(previous, 1.06)) {
    const finer = BINS[BINS.indexOf(previous) - 1];
    if (!finer || !fits(finer, 1.24)) return previous;
  }
  return BINS.find(bin => fits(bin, 1.16)) ?? BINS.at(-1)!;
}

/**
 * Fisheye distortion of a segment [0, length] around a focus point (Sarkar & Brown).
 * The focus stays in place; positions near it are spread by up to `strength + 1`.
 */
export function fisheye(position: number, focus: number, length: number, strength: number) {
  if (strength <= 0 || length <= 0) return position;
  const g = (t: number) => ((strength + 1) * t) / (strength * t + 1);
  if (position >= focus) {
    const room = length - focus;
    return room <= 0 ? position : focus + room * g((position - focus) / room);
  }
  const room = focus;
  return room <= 0 ? position : focus - room * g((focus - position) / room);
}

export type Interval = { start: number; end: number };

/**
 * Greedy lane packing: items are placed in the order given (most important first) in the lowest
 * lane where they do not overlap, with `gap` years between neighbours.
 */
export function packLanes<T extends Interval>(items: T[], gap: number): { lanes: number[]; count: number } {
  const occupied: Interval[][] = [];
  const lanes = items.map(item => {
    let lane = occupied.findIndex(taken =>
      taken.every(other => item.end + gap <= other.start || item.start >= other.end + gap));
    if (lane < 0) lane = occupied.push([]) - 1;
    occupied[lane].push(item);
    return lane;
  });
  return { lanes, count: occupied.length };
}

/** Axis graduation: a round step in years that leaves at least `minPx` between labels. */
export function tickStep(pxPerYear: number, minPx: number) {
  const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  return steps.find(step => step * pxPerYear >= minPx) ?? 1000;
}

/** Roman numeral for a century label. */
export function romanCentury(century: number) {
  const table: [number, string][] = [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let rest = century;
  let result = '';
  for (const [value, symbol] of table) {
    while (rest >= value) {
      result += symbol;
      rest -= value;
    }
  }
  return result;
}

/**
 * Smooth zoom path between two views (van Wijk & Nuij), as used by d3-zoom: on long jumps the
 * camera rises, travels and comes back down instead of sliding across empty centuries.
 */
export function zoomPath(from: { center: number; span: number }, to: { center: number; span: number }) {
  const rho = Math.SQRT2;
  const ux0 = from.center, w0 = from.span, ux1 = to.center, w1 = to.span;
  const dx = ux1 - ux0;
  const d2 = dx * dx;
  let S: number;
  let at: (t: number) => { center: number; span: number };
  if (d2 < 1e-9) {
    S = Math.log(w1 / w0) / rho;
    at = t => ({ center: ux0 + t * dx, span: w0 * Math.exp(rho * t * S) });
  } else {
    const d1 = Math.sqrt(d2);
    const b0 = (w1 * w1 - w0 * w0 + rho ** 4 * d2) / (2 * w0 * rho ** 2 * d1);
    const b1 = (w1 * w1 - w0 * w0 - rho ** 4 * d2) / (2 * w1 * rho ** 2 * d1);
    const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
    const r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
    S = (r1 - r0) / rho;
    at = t => {
      const s = t * S;
      const cosh0 = Math.cosh(r0);
      const u = (w0 / (rho ** 2 * d1)) * (cosh0 * Math.tanh(rho * s + r0) - Math.sinh(r0));
      return { center: ux0 + u * dx, span: (w0 * cosh0) / Math.cosh(rho * s + r0) };
    };
  }
  return { at, length: Math.abs(S) };
}

export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
