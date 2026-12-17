import { Renderer, type Sprite } from './renderer.ts';
import { TextureCache } from './textures.ts';
import {
  cardSize, chooseBin, easeInOut, fisheye, packLanes, pileCard, romanCentury, tickStep, zoomPath,
} from './layout.ts';
import {
  ERAS, FAMILIES, MOVEMENTS, MOVEMENT_BY_ID, belongsTo, familyColor, movementColor, type Movement,
} from './movements.ts';
import type { TimelineArtist, TimelineCatalogue, TimelineWork } from './catalogue.ts';

export type View = 'works' | 'artists' | 'movements';
export type Focus = { kind: 'movement'; id: string } | { kind: 'artist'; slug: string } | null;
export type Target =
  | { kind: 'work'; index: number }
  | { kind: 'artist'; index: number }
  | { kind: 'movement'; id: string };
export type Anchor = { x: number; y: number; w: number; h: number };
export type EngineCallbacks = {
  focus(focus: Focus): void;
  range(range: { start: number; end: number }): void;
  /** A work is opened in the viewer; an artist or a movement shows its works. */
  open(target: Target): void;
};

type Rgb = number[];
type Palette = {
  dark: boolean; bg: Rgb; panel: Rgb; card: Rgb; text: Rgb; muted: Rgb; subtle: Rgb;
  line: Rgb; accent: Rgb; gold: Rgb; shadow: number[];
};

type WorkNode = {
  index: number;
  work: TimelineWork;
  mid: number;
  url: string;
  /** Displayed state (screen pixels, y down) and target state. */
  x: number; y: number; z: number; w: number; h: number; alpha: number; shade: number; dim: number;
  tx: number; ty: number; tz: number; tw: number; th: number; talpha: number; tshade: number; tdim: number;
  placed: boolean;
  jitter: number;
  pile: number;
  rect: Anchor | null;
};

type Pile = {
  bin: number; items: number[]; x: number; top: number; rise: number; width: number; openTop: number;
  /** stack: closed pile; natural: open, every card visible; drum: open as a turning wheel. */
  mode: 'stack' | 'natural' | 'drum';
  /** Wheel position (layer at the centre, fractional while it turns) and where it is heading. */
  turn: number; goal: number;
  /** Layers drawn back to front, and the layer at the centre (drum only). */
  order: number[]; center: number;
};

type ArtistNode = { index: number; artist: TimelineArtist; lane: number; rect: Anchor | null };

type Text = {
  text: string; x: number; y: number; size: number; color: Rgb; alpha?: number;
  align?: CanvasTextAlign; weight?: number; family?: 'ui' | 'display'; maxWidth?: number; shadow?: boolean;
};

/** Caption of a work under its card: title, then artist. `y` is the top of the caption. */
type Label = { title: string; subtitle: string; x: number; y: number; maxWidth: number; box: boolean };

type Hit = { rect: Anchor; target: Target; action?: 'focus' | 'turn' };

/** Time span reachable on the axis. */
export const EXTENT = { start: 150, end: 2030 };
/** Share of the perspective lean of pile layers that is cancelled (0: true perspective, 1: none). */
const LEAN_COMPENSATION = 0.75;
const MIN_SPAN = 3;
const MAX_SPAN = EXTENT.end - EXTENT.start + 200;
const DEFAULT_ASPECT = 0.8;
/** Pointer travel, in pixels, that turns a wheel by one work (mouse, finger). */
const MOUSE_STEP = 14;
const TOUCH_STEP = 22;
/** Works per second at the very edge of a wheel, where it keeps turning on its own. */
const EDGE_SPEED = 16;

const mix = (a: Rgb, b: Rgb, t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const css = (rgb: Rgb, alpha = 1) =>
  `rgb(${Math.round(rgb[0] * 255)} ${Math.round(rgb[1] * 255)} ${Math.round(rgb[2] * 255)} / ${alpha})`;

export function thumbUrl(key: string) {
  return `/art-media/${key}/thumb.webp`;
}

export function previewUrl(key: string) {
  return `/art-media/${key}/preview.webp`;
}

export class TimelineEngine {
  private readonly renderer: Renderer;
  private readonly textures: TextureCache;
  private readonly context: CanvasRenderingContext2D;
  private readonly reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private width = 1;
  private height = 1;
  private compact = false;
  private view: View = 'works';
  private focus: Focus = null;
  private palette!: Palette;
  private movementRgb = new Map<string, Rgb>();

  // Camera: the displayed view eases toward the goal; flights follow a zoom path.
  private camera = { center: 1650, span: 500 };
  private goal = { center: 1650, span: 500 };
  private anchor: { year: number; fx: number } | null = null;
  private velocity = 0;
  private flight: { at: (t: number) => { center: number; span: number }; start: number; duration: number } | null = null;
  private previous = { center: 1650, span: 500, card: 60 };
  private dataExtent = EXTENT;
  /** Room for the titles under the piles, 0 when cards are too small to carry one. */
  private titleWidth = 0;
  /** Card size actually used by the piles in the last frame. */
  private workCard = 60;

  // Regions, in CSS pixels from the top of the canvas.
  private plotTop = 0;
  private plotBottom = 0;
  private stripTop = 0;
  private eraTop = 0;
  private axisTop = 0;
  private overviewTop = 0;

  // Content.
  private readonly nodes: WorkNode[];
  private readonly dated: number[];
  private piles: Pile[] = [];
  private bin = 0;
  private grouping = '';
  private openPile = -1;
  private pulled = -1;
  private readonly artistNodes: ArtistNode[];
  private readonly laneCount: number;
  private fishStrength = 0;
  private readonly stripLanes: Map<string, number>;
  private readonly stripCount: number;
  private readonly movementRows: Map<string, { family: number; row: number }>;
  private readonly familyRows: number[];
  private readonly histograms: Record<'works' | 'artists', { start: number; size: number; bins: { family: number; count: number }[][] }>;

  // Interaction.
  private pointer = { x: -1, y: -1, inside: false, type: 'mouse' };
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private gesture:
    | { kind: 'pan'; x: number; y: number; center: number; moved: boolean; time: number; samples: { x: number; t: number }[] }
    | { kind: 'pinch'; distance: number; span: number; year: number }
    | { kind: 'overview'; offset: number }
    /** A finger sliding up or down a pile leafs through it, as the mouse does by hovering. */
    | { kind: 'scrub'; pile: number; startY: number; startGoal: number; samples: { y: number; t: number }[] }
    | null = null;
  private hover: Target | null = null;
  private lastHover: Target | null = null;
  private selected: Target | null = null;
  private hits: Hit[] = [];
  private workOrder: number[] = [];
  private hoverKey = '';
  /** Large cards: wider columns, each showing its wheel with one work in large at the centre. */
  private large = false;
  /** Last pointer position over a wheel, to turn it by the pointer's movement. */
  private drumLast: { pile: Pile | null; y: number } = { pile: null, y: 0 };
  private rangeKey = '';

  // Frame.
  private sprites: Sprite[] = [];
  private spriteCount = 0;
  private texts: Text[] = [];
  private labels: Label[] = [];
  private frameRequest = 0;
  private lastFrame = 0;
  private textureMotion = false;
  private readonly cleanup: (() => void)[] = [];

  constructor(
    private readonly stage: HTMLElement,
    glCanvas: HTMLCanvasElement,
    private readonly textCanvas: HTMLCanvasElement,
    private readonly data: TimelineCatalogue,
    private readonly callbacks: EngineCallbacks,
  ) {
    this.renderer = new Renderer(glCanvas);
    this.textures = new TextureCache(this.renderer, () => this.invalidate());
    this.context = textCanvas.getContext('2d')!;

    this.nodes = data.works.map((work, index) => ({
      index, work,
      mid: work.start === undefined ? NaN : (work.start + work.end!) / 2,
      url: thumbUrl(work.key),
      x: 0, y: 0, z: 0, w: 0, h: 0, alpha: 0, shade: 0, dim: 0,
      tx: 0, ty: 0, tz: 0, tw: 0, th: 0, talpha: 0, tshade: 0, tdim: 0,
      placed: false,
      jitter: ((index * 2654435761) % 1000) / 1000 - 0.5,
      pile: -1, rect: null,
    }));
    this.dated = this.nodes.filter(node => Number.isFinite(node.mid)).map(node => node.index)
      .sort((a, b) => this.nodes[a].mid - this.nodes[b].mid || this.nodes[a].work.rank - this.nodes[b].work.rank);

    // Important artists take the lanes nearest to the axis.
    const ranked = data.artists.map((artist, index) => ({ artist, index }))
      .sort((a, b) => b.artist.works - a.artist.works || a.artist.start! - b.artist.start!);
    const packed = packLanes(ranked.map(({ artist }) => ({ start: artist.start!, end: artist.end! })), 2);
    this.artistNodes = data.artists.map((artist, index) => ({ index, artist, lane: 0, rect: null }));
    ranked.forEach(({ index }, order) => { this.artistNodes[index].lane = packed.lanes[order]; });
    this.laneCount = Math.max(1, packed.count);

    const byStart = [...MOVEMENTS].sort((a, b) => a.start - b.start || b.end - a.end);
    const strip = packLanes(byStart, 0);
    this.stripLanes = new Map(byStart.map((item, i) => [item.id, strip.lanes[i]]));
    this.stripCount = strip.count;

    this.movementRows = new Map();
    this.familyRows = FAMILIES.map((family, familyIndex) => {
      // Umbrella movements take the first row of their family.
      const members = MOVEMENTS.filter(item => item.family === family.id)
        .sort((a, b) => Number(!this.isUmbrella(a)) - Number(!this.isUmbrella(b)) || a.start - b.start);
      const lanes = packLanes(members, 4);
      members.forEach((item, i) => this.movementRows.set(item.id, { family: familyIndex, row: lanes.lanes[i] }));
      return lanes.count;
    });

    this.histograms = { works: this.histogram('works'), artists: this.histogram('artists') };
    const earliest = Math.min(...this.dated.map(index => this.nodes[index].mid), ...data.artists.map(artist => artist.start ?? Infinity));
    this.dataExtent = {
      start: Number.isFinite(earliest) ? Math.max(EXTENT.start, Math.floor((earliest - 60) / 100) * 100) : EXTENT.start,
      end: EXTENT.end,
    };

    this.readTheme();
    this.bind();
    this.resize();
    this.showAll(false);
  }

  /* Public commands ---------------------------------------------------------------------------- */

  setView(view: View) {
    if (view === this.view) return;
    this.view = view;
    this.hover = null;
    this.openPile = -1;
    if (this.selected && this.selected.kind !== this.targetKind(view)) this.selected = null;
    this.layoutRegions();
    this.constrainGoal();
    this.invalidate();
  }

  setFocus(focus: Focus, fly = true) {
    this.focus = focus;
    this.grouping = '';
    // A selected work hidden by the new highlight is let go.
    if (this.selected?.kind === 'work' && !this.matchesWork(this.nodes[this.selected.index].work)) this.selected = null;
    this.callbacks.focus(focus);
    if (fly && focus?.kind === 'movement') {
      const item = MOVEMENT_BY_ID.get(focus.id)!;
      this.flyToRange(item.start, Math.min(item.end, 2026));
    } else if (fly && focus?.kind === 'artist') {
      const mids = this.dated.map(i => this.nodes[i]).filter(node => node.work.artist === focus.slug).map(node => node.mid);
      const artist = this.data.artists.find(item => item.slug === focus.slug);
      if (mids.length) this.flyToRange(Math.min(...mids) - 2, Math.max(...mids) + 2);
      else if (artist) this.flyToRange(artist.start!, artist.end!);
    }
    this.invalidate();
  }

  /** Shows a target: switches view if needed, selects it and brings it into view. */
  reveal(target: Target) {
    const view = target.kind === 'work' ? 'works' : target.kind === 'artist' ? 'artists' : this.view;
    this.setView(view);
    this.select(target, true);
  }

  zoomBy(factor: number) {
    this.anchor = { year: this.camera.center, fx: 0.5 };
    this.setGoalSpan(this.goal.span * factor);
  }

  showAll(animate = true) {
    // With a highlight, "all" means all of its works.
    const shown = this.dated.filter(i => this.matchesWork(this.nodes[i].work));
    const mids = (shown.length ? shown : this.dated).map(i => this.nodes[i].mid);
    const start = mids.length ? mids[Math.floor(mids.length * 0.005)] : 1300;
    const end = mids.length ? mids[Math.ceil(mids.length * 0.995) - 1] : 1950;
    if (animate) this.flyToRange(start, end);
    else {
      const span = (end - start) * 1.12;
      this.camera = { center: (start + end) / 2, span };
      this.goal = { ...this.camera };
    }
    this.invalidate();
  }

  flyToRange(start: number, end: number) {
    const span = clamp((end - start) * 1.18, MIN_SPAN * 2, MAX_SPAN);
    this.flyTo({ center: (start + end) / 2, span });
  }

  /** Previous or next item of the current view, in chronological order. */
  step(direction: 1 | -1) {
    const list = this.sequence();
    if (!list.length) return;
    const current = this.selected && this.selected.kind === this.targetKind(this.view)
      ? list.findIndex(target => this.sameTarget(target, this.selected!)) : -1;
    let next: number;
    if (current >= 0) next = clamp(current + direction, 0, list.length - 1);
    else {
      const positions = list.map(target => this.targetYear(target));
      next = direction > 0
        ? Math.max(0, positions.findIndex(year => year >= this.camera.center))
        : Math.max(0, positions.findLastIndex(year => year <= this.camera.center));
    }
    this.select(list[next], true);
  }

  select(target: Target | null, fly = false) {
    this.selected = target;
    if (target && fly) this.bringIntoView(target);
    this.invalidate();
  }

  setLarge(large: boolean) {
    if (large === this.large) return;
    this.large = large;
    this.grouping = '';
    this.invalidate();
  }

  /**
   * Works in the order of the tiles on screen: pile after pile in time, each pile from its front
   * card to the back, limited to the highlighted movement or artist. The viewer browses this list.
   */
  viewerOrder(): number[] {
    const order = this.piles.length ? this.piles.flatMap(pile => pile.items) : this.dated;
    return order.filter(index => this.matchesWork(this.nodes[index].work));
  }

  clearSelection() {
    if (this.selected) this.select(null);
    else if (this.focus) this.setFocus(null, false);
  }

  refreshTheme() {
    this.readTheme();
    this.invalidate();
  }

  destroy() {
    cancelAnimationFrame(this.frameRequest);
    for (const undo of this.cleanup) undo();
    this.renderer.dispose();
  }

  /* Setup -------------------------------------------------------------------------------------- */

  private readTheme() {
    const probe = document.createElement('span');
    this.stage.append(probe);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const paint = canvas.getContext('2d', { willReadFrequently: true })!;
    const read = (variable: string, fallback: string): number[] => {
      probe.style.color = fallback;
      probe.style.color = `var(${variable}, ${fallback})`;
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = getComputedStyle(probe).color;
      paint.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
      return [r / 255, g / 255, b / 255, a / 255];
    };
    const dark = document.documentElement.dataset.theme === 'dark';
    const bg = read('--bg', dark ? '#12100e' : '#f1eadc');
    const over = (value: number[]) => mix(bg, value, value[3]);
    this.palette = {
      dark,
      bg,
      panel: over(read('--bg-secondary', '#e8decd')),
      card: over(read('--card', '#f8f2e7')),
      text: over(read('--text', '#241e18')),
      muted: over(read('--text-muted', '#655b50')),
      subtle: over(read('--text-subtle', '#887c6d')),
      line: over(read('--border', '#cfc4b2')),
      accent: over(read('--accent', '#762333')),
      gold: over(read('--gold', '#9a7b3d')),
      shadow: dark ? [0, 0, 0, 0.7] : [0.16, 0.11, 0.06, 0.42],
    };
    probe.remove();
    const theme = dark ? 'dark' : 'light';
    this.movementRgb = new Map(MOVEMENTS.map(item => [item.id, movementColor(item.id, theme)]));
    this.renderer.setTheme(this.palette.bg, this.palette.shadow);
  }

  private bind() {
    const on = <K extends keyof HTMLElementEventMap>(target: HTMLElement | Window, type: K, handler: (event: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions) => {
      target.addEventListener(type, handler as EventListener, options);
      this.cleanup.push(() => target.removeEventListener(type, handler as EventListener, options));
    };
    on(this.stage, 'wheel', event => this.onWheel(event), { passive: false });
    on(this.stage, 'pointerdown', event => this.onPointerDown(event));
    on(this.stage, 'pointermove', event => this.onPointerMove(event));
    on(this.stage, 'pointerup', event => this.onPointerUp(event));
    on(this.stage, 'pointercancel', event => this.onPointerUp(event, true));
    on(this.stage, 'pointerleave', event => {
      if (event.pointerType === 'mouse' && !this.gesture) {
        this.pointer.inside = false;
        this.invalidate();
      }
    });
    on(this.stage, 'dblclick', event => this.onDoubleClick(event));
    on(window, 'keydown', event => this.onKey(event));
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(this.stage);
    this.cleanup.push(() => observer.disconnect());
    const theme = new MutationObserver(() => this.refreshTheme());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.cleanup.push(() => theme.disconnect());
  }

  private resize() {
    const box = this.stage.getBoundingClientRect();
    this.width = Math.max(1, box.width);
    this.height = Math.max(1, box.height);
    this.compact = this.width < 700 || this.height < 520;
    this.renderer.resize(this.width, this.height);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.textCanvas.width = Math.round(this.width * ratio);
    this.textCanvas.height = Math.round(this.height * ratio);
    this.context.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.layoutRegions();
  }

  /** Bands from the bottom up: overview, axis, eras, movement strip (not in the movements view), plot. */
  private layoutRegions() {
    const overview = this.compact ? 34 : 42;
    const axis = 22;
    const eras = 18;
    const strip = this.view === 'movements' ? 0 : this.stripCount * this.laneHeight + 6;
    this.overviewTop = this.height - overview;
    this.axisTop = this.overviewTop - axis;
    this.eraTop = this.axisTop - eras;
    this.stripTop = this.eraTop - strip;
    // The top band, under the floating controls, names the centuries; piles never rise into it.
    this.plotTop = this.compact ? 46 : 54;
    this.plotBottom = this.stripTop - 6;
    this.invalidate();
  }

  private histogram(kind: 'works' | 'artists') {
    const size = 10;
    const start = EXTENT.start;
    const bins = Array.from({ length: Math.ceil((EXTENT.end - start) / size) }, () =>
      FAMILIES.map((_, family) => ({ family, count: 0 })).concat({ family: -1, count: 0 }));
    const family = (ids: string[]) => {
      const item = ids[0] ? MOVEMENT_BY_ID.get(ids[0]) : undefined;
      return item ? FAMILIES.findIndex(f => f.id === item.family) : FAMILIES.length;
    };
    if (kind === 'works') {
      for (const index of this.dated) {
        const node = this.nodes[index];
        const bin = Math.floor((node.mid - start) / size);
        if (bins[bin]) bins[bin][family(node.work.movements)].count++;
      }
    } else {
      for (const artist of this.data.artists) {
        for (let year = Math.ceil(artist.start! / size) * size; year < artist.end!; year += size) {
          const bin = Math.floor((year - start) / size);
          if (bins[bin]) bins[bin][family(artist.movements)].count++;
        }
      }
    }
    return { start, size, bins };
  }

  /* Coordinates ------------------------------------------------------------------------------- */

  private get pxPerYear() {
    return this.width / this.camera.span;
  }

  private yearToX(year: number) {
    return this.width / 2 + (year - this.camera.center) * this.pxPerYear;
  }

  private xToYear(x: number) {
    return this.camera.center + (x - this.width / 2) / this.pxPerYear;
  }

  /** Years the current view can travel through: the works and artists start where the data starts. */
  private get extent() {
    return this.view === 'movements' ? EXTENT : this.dataExtent;
  }

  private overviewX(year: number) {
    const { start, end } = this.extent;
    return 12 + (year - start) / (end - start) * (this.width - 24);
  }

  private overviewYear(x: number) {
    const { start, end } = this.extent;
    return start + (x - 12) / (this.width - 24) * (end - start);
  }

  /* Camera ------------------------------------------------------------------------------------ */

  private setGoalSpan(span: number) {
    this.flight = null;
    this.goal.span = clamp(span, MIN_SPAN, MAX_SPAN);
    if (this.anchor) this.goal.center = this.anchor.year - (this.anchor.fx - 0.5) * this.goal.span;
    this.constrainGoal();
    this.invalidate();
  }

  private constrainGoal() {
    const margin = this.goal.span * 0.35;
    const { start, end } = this.extent;
    this.goal.center = clamp(this.goal.center, start - margin, end + margin);
  }

  flyTo(view: { center: number; span: number }) {
    this.anchor = null;
    this.velocity = 0;
    const to = { center: view.center, span: clamp(view.span, MIN_SPAN, MAX_SPAN) };
    if (this.reduceMotion) {
      this.camera = { ...to };
      this.goal = { ...to };
      this.flight = null;
    } else {
      const path = zoomPath(this.camera, to);
      this.flight = { at: path.at, start: performance.now(), duration: clamp(path.length * 520, 380, 1500) };
      this.goal = { ...to };
    }
    this.invalidate();
  }

  /** Advances the camera; returns true while it still moves. */
  private stepCamera(dt: number, now: number) {
    if (this.flight) {
      const t = clamp((now - this.flight.start) / this.flight.duration, 0, 1);
      this.camera = this.flight.at(easeInOut(t));
      if (t >= 1) {
        this.camera = { ...this.goal };
        this.flight = null;
      }
      return true;
    }
    let moving = false;
    if (this.velocity && !this.gesture) {
      this.goal.center += this.velocity * dt;
      this.velocity *= Math.exp(-dt * 4.2);
      this.constrainGoal();
      if (Math.abs(this.velocity * this.pxPerYear) < 8) this.velocity = 0;
      moving = true;
    }
    const k = 1 - Math.exp(-dt * (this.reduceMotion ? 40 : 15));
    const logSpan = Math.log(this.camera.span);
    const goalLog = Math.log(this.goal.span);
    const span = Math.abs(goalLog - logSpan) < 1e-4 ? this.goal.span : Math.exp(logSpan + (goalLog - logSpan) * k);
    let center: number;
    if (this.anchor && !this.velocity) center = this.anchor.year - (this.anchor.fx - 0.5) * span;
    else {
      const delta = this.goal.center - this.camera.center;
      center = Math.abs(delta * this.pxPerYear) < 0.05 ? this.goal.center : this.camera.center + delta * k;
    }
    moving ||= span !== this.camera.span || center !== this.camera.center;
    this.camera = { center, span };
    return moving;
  }

  /* Input ------------------------------------------------------------------------------------- */

  private local(event: PointerEvent | WheelEvent | MouseEvent) {
    const box = this.stage.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private onWheel(event: WheelEvent) {
    event.preventDefault();
    const { x, y } = this.local(event);
    const scale = event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? this.height : 1;
    const dx = event.deltaX * scale;
    const dy = event.deltaY * scale;
    this.flight = null;
    // Horizontal swipes pan; vertical wheel and pinch (ctrlKey) zoom around the pointer.
    if (Math.abs(dx) > Math.abs(dy) && !event.ctrlKey) {
      this.anchor = null;
      this.velocity = 0;
      this.goal.center += dx / this.pxPerYear;
      this.camera.center = this.goal.center;
      this.constrainGoal();
      this.invalidate();
      return;
    }
    const overview = y >= this.overviewTop;
    const year = overview ? this.overviewYear(x) : this.xToYear(x);
    this.anchor = { year, fx: overview ? (year - this.camera.center) / this.camera.span + 0.5 : x / this.width };
    this.velocity = 0;
    const intensity = event.ctrlKey ? 0.01 : 0.0016;
    this.setGoalSpan(this.goal.span * Math.exp(clamp(dy, -240, 240) * intensity));
  }

  private onPointerDown(event: PointerEvent) {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const point = this.local(event);
    this.pointer = { ...point, inside: true, type: event.pointerType };
    this.pointers.set(event.pointerId, point);
    this.stage.setPointerCapture(event.pointerId);
    this.flight = null;
    this.velocity = 0;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const middle = (a.x + b.x) / 2;
      this.gesture = { kind: 'pinch', distance: Math.max(20, Math.abs(a.x - b.x) + Math.abs(a.y - b.y) * 0.3), span: this.camera.span, year: this.xToYear(middle) };
      return;
    }
    if (point.y >= this.overviewTop) {
      const left = this.overviewX(this.camera.center - this.camera.span / 2);
      const right = this.overviewX(this.camera.center + this.camera.span / 2);
      const inside = point.x >= left - 4 && point.x <= right + 4;
      if (!inside) {
        this.goal.center = this.camera.center = this.overviewYear(point.x);
        this.anchor = null;
      }
      this.gesture = { kind: 'overview', offset: this.overviewYear(point.x) - this.camera.center };
      this.invalidate();
      return;
    }
    this.gesture = { kind: 'pan', x: point.x, y: point.y, center: this.camera.center, moved: false, time: performance.now(), samples: [{ x: point.x, t: performance.now() }] };
  }

  private onPointerMove(event: PointerEvent) {
    const point = this.local(event);
    this.pointer = { ...point, inside: true, type: event.pointerType };
    if (this.pointers.has(event.pointerId)) this.pointers.set(event.pointerId, point);
    const gesture = this.gesture;
    if (gesture?.kind === 'pinch' && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const distance = Math.max(20, Math.abs(a.x - b.x) + Math.abs(a.y - b.y) * 0.3);
      const middle = (a.x + b.x) / 2;
      const span = clamp(gesture.span * gesture.distance / distance, MIN_SPAN, MAX_SPAN);
      this.camera.span = this.goal.span = span;
      this.camera.center = this.goal.center = gesture.year - (middle / this.width - 0.5) * span;
      this.anchor = null;
    } else if (gesture?.kind === 'overview') {
      this.camera.center = this.goal.center = clamp(this.overviewYear(point.x) - gesture.offset, this.extent.start, this.extent.end);
      this.anchor = null;
    } else if (gesture?.kind === 'scrub') {
      const now = performance.now();
      gesture.samples.push({ y: point.y, t: now });
      while (gesture.samples.length > 2 && now - gesture.samples[0].t > 90) gesture.samples.shift();
    } else if (gesture?.kind === 'pan') {
      const dx = point.x - gesture.x;
      if (!gesture.moved && Math.hypot(dx, point.y - gesture.y) > 6) {
        // On a touch screen a pile belongs to leafing: sliding the view or zooming starts
        // outside the piles.
        const pile = event.pointerType === 'mouse' ? -1 : this.pileAt(gesture.x, gesture.y);
        if (pile >= 0) {
          const now = performance.now();
          this.gesture = { kind: 'scrub', pile, startY: gesture.y, startGoal: this.piles[pile].goal, samples: [{ y: point.y, t: now }] };
          this.invalidate();
          return;
        }
        gesture.moved = true;
      }
      if (gesture.moved) {
        this.anchor = null;
        this.camera.center = this.goal.center = gesture.center - dx / this.pxPerYear;
        this.constrainGoal();
        this.camera.center = this.goal.center;
        const now = performance.now();
        gesture.samples.push({ x: point.x, t: now });
        while (gesture.samples.length > 2 && now - gesture.samples[0].t > 90) gesture.samples.shift();
      }
    }
    this.invalidate();
  }

  private onPointerUp(event: PointerEvent, cancelled = false) {
    const gesture = this.gesture;
    this.pointers.delete(event.pointerId);
    if (this.stage.hasPointerCapture(event.pointerId)) this.stage.releasePointerCapture(event.pointerId);
    if (gesture?.kind === 'pinch') {
      if (!this.pointers.size) this.gesture = null;
      return;
    }
    this.gesture = null;
    if (event.pointerType !== 'mouse') this.pointer.inside = false;
    if (gesture?.kind === 'scrub') {
      const pile = this.piles[gesture.pile];
      if (!cancelled && pile?.mode === 'drum') {
        // A flick keeps the wheel turning for a moment, then the work it stops on stays there.
        const first = gesture.samples[0];
        const last = gesture.samples.at(-1)!;
        const elapsed = (last.t - first.t) / 1000;
        if (elapsed > 0 && performance.now() - last.t < 80) {
          const speed = (last.y - first.y) / elapsed / TOUCH_STEP;
          pile.goal = clamp(pile.goal + clamp(speed, -60, 60) * 0.35, 0, pile.items.length - 1);
        }
        pile.goal = Math.round(pile.goal);
        this.select({ kind: 'work', index: pile.items[pile.goal] });
      } else if (!cancelled && this.hover?.kind === 'work') {
        // The card the finger stopped on stays lifted; a tap on it opens it.
        this.select(this.hover);
      }
      return this.invalidate();
    }
    if (cancelled || !gesture) return this.invalidate();
    if (gesture.kind === 'pan' && gesture.moved) {
      const first = gesture.samples[0];
      const last = gesture.samples.at(-1)!;
      const elapsed = (last.t - first.t) / 1000;
      if (elapsed > 0 && performance.now() - last.t < 80) {
        const pxPerSecond = (last.x - first.x) / elapsed;
        this.velocity = -clamp(pxPerSecond, -6000, 6000) / this.pxPerYear;
      }
    } else if (gesture.kind === 'pan') {
      this.onTap(this.local(event), event.pointerType);
    }
    this.invalidate();
  }

  private onTap(point: { x: number; y: number }, type: string) {
    this.pointer = { ...point, inside: type === 'mouse', type };
    const target = this.hitTest(point);
    if (!target) {
      this.select(null);
      return;
    }
    if (target.action === 'turn' && target.target.kind === 'work') {
      // A work turned away on a wheel comes to the centre; the centre one opens.
      const node = this.nodes[target.target.index];
      const pile = this.piles[node.pile];
      if (pile) pile.goal = pile.items.indexOf(node.index);
      this.invalidate();
      return;
    }
    if ('action' in target && target.action === 'focus') {
      const id = (target.target as { id: string }).id;
      const active = this.focus?.kind === 'movement' && this.focus.id === id;
      this.setFocus(active ? null : { kind: 'movement', id }, !active);
      this.select(active ? null : target.target);
      return;
    }
    // A work opens in the viewer and stays selected behind it; an artist or a movement shows
    // its works. In an open pile, the layer pulled out under the pointer is the one opened.
    const chosen = target.target;
    if (chosen.kind === 'work') this.select(chosen);
    this.callbacks.open(chosen);
  }

  private onDoubleClick(event: MouseEvent) {
    const point = this.local(event);
    if (point.y >= this.overviewTop || this.hitTest(point)) return;
    this.anchor = { year: this.xToYear(point.x), fx: point.x / this.width };
    this.setGoalSpan(this.goal.span / 2.2);
  }

  private onKey(event: KeyboardEvent) {
    const element = event.target as HTMLElement | null;
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey) return;
    if (element?.closest('input, textarea, select, [contenteditable="true"], dialog, .lightbox')) return;
    if (document.getElementById('lightbox')?.hidden === false) return;
    const keys: Record<string, () => void> = {
      ArrowRight: () => this.step(1),
      ArrowLeft: () => this.step(-1),
      ArrowUp: () => this.stepLayer(1),
      ArrowDown: () => this.stepLayer(-1),
      '+': () => this.zoomBy(1 / 1.6),
      '=': () => this.zoomBy(1 / 1.6),
      '-': () => this.zoomBy(1.6),
      '0': () => this.showAll(),
      Enter: () => this.selected && this.callbacks.open(this.selected),
      Escape: () => this.clearSelection(),
    };
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  /** Moves through the layers of the open pile. */
  private stepLayer(direction: 1 | -1) {
    if (this.view !== 'works' || this.selected?.kind !== 'work') return;
    const pile = this.piles[this.nodes[this.selected.index].pile];
    if (!pile) return;
    const position = pile.items.indexOf(this.selected.index);
    const next = pile.items[clamp(position + direction, 0, pile.items.length - 1)];
    this.select({ kind: 'work', index: next });
  }

  /* Targets ----------------------------------------------------------------------------------- */

  private targetKind(view: View): Target['kind'] {
    return view === 'works' ? 'work' : view === 'artists' ? 'artist' : 'movement';
  }

  private sameTarget(a: Target, b: Target) {
    return a.kind === b.kind && (a.kind === 'movement' ? a.id === (b as { id: string }).id : a.index === (b as { index: number }).index);
  }

  private targetYear(target: Target) {
    if (target.kind === 'work') return this.nodes[target.index].mid;
    if (target.kind === 'artist') {
      const artist = this.data.artists[target.index];
      return (artist.start! + artist.end!) / 2;
    }
    const item = MOVEMENT_BY_ID.get(target.id)!;
    return (item.start + Math.min(item.end, 2026)) / 2;
  }

  private matchesWork(work: TimelineWork) {
    const focus = this.focus;
    if (!focus) return true;
    if (focus.kind === 'artist') return work.artist === focus.slug;
    return work.movements.some(id => belongsTo(id, focus.id));
  }

  private matchesArtist(artist: TimelineArtist) {
    const focus = this.focus;
    if (!focus) return true;
    if (focus.kind === 'artist') return artist.slug === focus.slug;
    return artist.movements.some(id => belongsTo(id, focus.id));
  }

  private sequence(): Target[] {
    if (this.view === 'works') {
      return this.dated.filter(i => this.matchesWork(this.nodes[i].work)).map(index => ({ kind: 'work', index }));
    }
    if (this.view === 'artists') {
      return this.data.artists.map((artist, index) => ({ artist, index }))
        .filter(({ artist }) => this.matchesArtist(artist))
        .sort((a, b) => a.artist.start! - b.artist.start!)
        .map(({ index }) => ({ kind: 'artist', index }));
    }
    return [...MOVEMENTS].sort((a, b) => a.start - b.start).map(item => ({ kind: 'movement', id: item.id }));
  }

  private bringIntoView(target: Target) {
    const left = this.camera.center - this.camera.span * 0.38;
    const right = this.camera.center + this.camera.span * 0.38;
    if (target.kind === 'work') {
      const year = this.nodes[target.index].mid;
      if (!Number.isFinite(year)) return;
      // Step at a zoom where cards are large enough to be read.
      const span = Math.min(this.goal.span, this.width / 4.2);
      if (span < this.goal.span * 0.95 || year < left || year > right) this.flyTo({ center: year, span });
    } else if (target.kind === 'artist') {
      const artist = this.data.artists[target.index];
      const span = Math.max(Math.min(this.goal.span, 400), (artist.end! - artist.start!) * 1.8);
      if (artist.start! < this.camera.center - this.camera.span / 2 || artist.end! > this.camera.center + this.camera.span / 2 || span < this.goal.span * 0.95) {
        this.flyTo({ center: (artist.start! + artist.end!) / 2, span });
      }
    } else {
      const item = MOVEMENT_BY_ID.get(target.id)!;
      this.flyToRange(item.start, Math.min(item.end, 2026));
    }
  }

  private hitTest(point: { x: number; y: number }): Hit | null {
    for (let i = this.hits.length - 1; i >= 0; i--) {
      const { rect } = this.hits[i];
      if (point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h) return this.hits[i];
    }
    return null;
  }

  /* Frame ------------------------------------------------------------------------------------- */

  invalidate() {
    if (!this.frameRequest) this.frameRequest = requestAnimationFrame(now => this.frame(now));
  }

  private frame(now: number) {
    this.frameRequest = 0;
    const dt = this.lastFrame ? clamp((now - this.lastFrame) / 1000, 0, 0.05) : 1 / 60;
    this.lastFrame = now;
    const cameraMoving = this.stepCamera(dt, now);
    this.spriteCount = 0;
    this.texts = [];
    this.labels = [];
    this.hits = [];
    // Hover is recomputed from the pointer on every frame, so it never outlives what is under it.
    // Bars drawn before their hover is known use the previous frame's.
    this.lastHover = this.hover;
    this.hover = null;
    this.textureMotion = false;
    this.textures.begin();

    const card = cardSize(this.pxPerYear, this.compact, this.plotBottom - this.plotTop);
    this.drawGrid();
    let settling = false;
    if (this.view === 'works') settling = this.layoutWorks(dt, now, card);
    else if (this.view === 'artists') settling = this.layoutArtists(dt, now);
    else this.layoutMovements();
    if (this.view !== 'movements') this.drawStrip();
    this.drawEras();
    this.drawAxis();
    this.drawOverview();
    this.previous = { ...this.camera, card: this.view === 'works' ? this.workCard : card };

    this.renderer.draw(this.sprites.slice(0, this.spriteCount), !this.gesture || this.textures.busy);
    this.paintTexts();
    this.textures.pump();
    this.publish();

    if (cameraMoving || settling || this.textureMotion || this.textures.busy) this.invalidate();
    else this.lastFrame = 0;
  }

  private sprite(): Sprite {
    let sprite = this.sprites[this.spriteCount];
    if (!sprite) {
      sprite = { x: 0, y: 0, w: 0, h: 0, z: 0, fill: [0, 0, 0], alpha: 1 };
      this.sprites[this.spriteCount] = sprite;
    }
    this.spriteCount++;
    sprite.stroke = undefined; sprite.strokeWidth = 0; sprite.radius = 0; sprite.shadow = 0;
    sprite.dim = 0; sprite.shade = 0; sprite.uv = null; sprite.image = 0; sprite.fadeLeft = 0; sprite.fadeRight = 0;
    sprite.z = 0;
    return sprite;
  }

  /** Adds a rectangle given in screen coordinates (top-left origin). */
  private rect(x: number, y: number, w: number, h: number, fill: Rgb, alpha = 1, options: Partial<Sprite> = {}) {
    const sprite = this.sprite();
    sprite.x = x + w / 2;
    sprite.y = this.height - (y + h / 2);
    sprite.w = w;
    sprite.h = h;
    sprite.fill = fill;
    sprite.alpha = alpha;
    Object.assign(sprite, options);
    return sprite;
  }

  private text(item: Text) {
    this.texts.push(item);
  }

  private publish() {
    // Bars drawn before the hover is known (movements view) need one more frame when it changes.
    const hoverKey = this.hover ? JSON.stringify(this.hover) : '';
    if (hoverKey !== this.hoverKey) {
      this.hoverKey = hoverKey;
      this.invalidate();
      // The pointer says what can be clicked: works open in the viewer, the rest shows works.
      this.stage.style.cursor = !this.hover ? '' : this.hover.kind === 'work' ? 'zoom-in' : 'pointer';
    }
    const start = Math.round(this.camera.center - this.camera.span / 2);
    const end = Math.round(this.camera.center + this.camera.span / 2);
    const range = `${start}|${end}`;
    if (range !== this.rangeKey) {
      this.rangeKey = range;
      this.callbacks.range({ start, end });
    }
  }

  /* Background -------------------------------------------------------------------------------- */

  private drawGrid() {
    const { line, subtle } = this.palette;
    const step = tickStep(this.pxPerYear, this.compact ? 64 : 84);
    const first = Math.floor(this.xToYear(0) / step) * step;
    const last = this.xToYear(this.width);
    const height = this.plotBottom - this.plotTop + 4;
    for (let year = first; year <= last; year += step) {
      const x = this.yearToX(year);
      const century = year % 100 === 0;
      this.rect(Math.round(x) - 0.5, this.plotTop - 4, 1, height, line, century ? 0.55 : 0.28);
    }
    // Centuries are named at the top of the plot once they are wide enough.
    const width = 100 * this.pxPerYear;
    if (width >= 150) {
      for (let century = Math.floor(this.xToYear(0) / 100); century * 100 <= last; century++) {
        if (century < 0) continue;
        const left = Math.max(this.yearToX(century * 100), 0);
        const right = Math.min(this.yearToX(century * 100 + 100), this.width);
        if (right - left < 110) continue;
        this.text({
          text: `${romanCentury(century + 1)}ᵉ siècle`, x: (left + right) / 2, y: this.plotTop + 8,
          size: 13, color: subtle, alpha: 0.9, align: 'center', family: 'display', weight: 500,
        });
      }
    }
  }

  /* Works ------------------------------------------------------------------------------------- */

  private regroup(bin: number, key: string) {
    this.grouping = key;
    this.bin = bin;
    const groups = new Map<number, number[]>();
    for (const node of this.nodes) node.pile = -1;
    for (const index of this.dated) {
      // A highlighted movement or artist keeps only its own works: piles shrink and are easier
      // to browse, and their counts are those of the highlight.
      if (!this.matchesWork(this.nodes[index].work)) {
        this.nodes[index].placed = false;
        this.nodes[index].rect = null;
        continue;
      }
      const slot = Math.floor(this.nodes[index].mid / bin);
      if (!groups.has(slot)) groups.set(slot, []);
      groups.get(slot)!.push(index);
    }
    this.piles = [...groups].sort((a, b) => a[0] - b[0]).map(([slot, items]) => ({
      bin: slot,
      // The best ranked work covers the pile.
      items: items.sort((a, b) => this.nodes[a].work.rank - this.nodes[b].work.rank),
      x: 0, top: 0, rise: 0, width: 0, openTop: 0,
      mode: 'stack' as const, turn: 0, goal: 0, order: [], center: -1,
    }));
    this.piles.forEach((pile, p) => pile.items.forEach(index => { this.nodes[index].pile = p; }));
    if (this.openPile >= this.piles.length) this.openPile = -1;
  }

  private size(node: WorkNode, card: number) {
    const aspect = clamp(this.textures.aspect(node.url) ?? DEFAULT_ASPECT, 0.45, 2.2);
    return aspect >= 1 ? [card, card / aspect] : [card * aspect, card];
  }

  private layoutWorks(dt: number, now: number, nominal: number): boolean {
    const ppy = this.pxPerYear;
    const plot = this.plotBottom - this.plotTop;
    if (this.large) nominal = Math.min(nominal * 1.7, plot * 0.42);
    const bin = chooseBin(ppy, nominal, this.bin || undefined);
    const focusKey = this.focus ? JSON.stringify(this.focus) : '';
    const groupKey = `${bin}|${focusKey}|${this.large}`;
    if (groupKey !== this.grouping) this.regroup(bin, groupKey);
    const card = Math.max(nominal, pileCard(nominal, bin * ppy, plot - 24));
    // Large cards carry their title underneath, in a band kept free above the movement strip.
    this.titleWidth = card >= 96 ? bin * ppy - 14 : 0;
    const base = this.plotBottom - 2 - (this.titleWidth ? 34 : 0);
    const room = base - this.plotTop - 22;

    // Keep nodes attached to the timeline while the camera moves; only layout changes animate.
    const before = this.previous;
    const ratio = card / before.card;
    this.workCard = card;
    const shift = (x: number) => this.yearToX(before.center + (x - this.width / 2) * before.span / this.width);

    for (const pile of this.piles) {
      pile.x = this.yearToX((pile.bin + 0.5) * bin);
      const n = pile.items.length;
      pile.rise = n > 1 ? Math.min(card * Math.min(2.3, 0.22 + 0.26 * Math.log2(n)), room - card) : 0;
      pile.width = card;
      pile.top = this.large ? base - room : base - card - pile.rise;
    }
    this.openPile = this.choosePile(base);
    this.pulled = -1;

    let turning = false;
    let overDrum = false;
    for (let p = 0; p < this.piles.length; p++) {
      const pile = this.piles[p];
      if (pile.x < -card * 3 || pile.x > this.width + card * 3) {
        for (const index of pile.items) this.nodes[index].placed = false;
        pile.mode = 'stack';
        continue;
      }
      const open = p === this.openPile;
      if (this.large || (open && !this.fitsOpen(pile, room, card))) {
        const result = this.placeDrum(pile, p, base, room, card, open, dt);
        turning ||= result.turning;
        overDrum ||= result.pointed;
      } else if (open) {
        pile.mode = 'natural';
        this.placeOpenPile(pile, base, room, card);
      } else {
        pile.mode = 'stack';
        this.placePile(pile, base, card);
      }
    }
    if (!overDrum) this.drumLast.pile = null;

    // Ease every visible node toward its place.
    const k = 1 - Math.exp(-dt * (this.reduceMotion ? 60 : 13));
    const kDrum = 1 - Math.exp(-dt * (this.reduceMotion ? 60 : 30));
    let moving = turning;
    for (const pile of this.piles) {
      if (pile.x < -card * 3 || pile.x > this.width + card * 3) continue;
      for (const index of pile.items) {
        const node = this.nodes[index];
        if (!node.placed) {
          // Works that come back (a highlight removed, a pile entering the view) fade in.
          node.x = node.tx; node.y = node.ty; node.z = node.tz; node.w = node.tw; node.h = node.th;
          node.alpha = 0; node.shade = node.tshade; node.dim = node.tdim;
          node.placed = true;
          moving = true;
          continue;
        }
        // Wheels follow their own eased rotation: their cards only need a quick catch-up.
        const quick = pile.mode === 'drum' ? kDrum : k;
        node.x = shift(node.x);
        node.w *= ratio; node.h *= ratio; node.z *= ratio;
        node.y = base - (base - node.y) * ratio;
        const ease = (from: number, to: number, threshold: number) => {
          const delta = to - from;
          if (Math.abs(delta) < threshold) return to;
          moving = true;
          return from + delta * quick;
        };
        node.x = ease(node.x, node.tx, 0.05); node.y = ease(node.y, node.ty, 0.05); node.z = ease(node.z, node.tz, 0.05);
        node.w = ease(node.w, node.tw, 0.05); node.h = ease(node.h, node.th, 0.05);
        node.alpha = ease(node.alpha, node.talpha, 0.004); node.shade = ease(node.shade, node.tshade, 0.004);
        node.dim = ease(node.dim, node.tdim, 0.004);
      }
    }
    this.emitWorks(now, card);
    return moving;
  }

  /** The pile under the pointer opens; a selected work keeps its pile open. */
  /** A press that has not moved yet is still a click, not a drag. */
  private get dragging() {
    const gesture = this.gesture;
    return Boolean(gesture && gesture.kind !== 'scrub' && (gesture.kind !== 'pan' || gesture.moved));
  }

  /** Pile drawn under a point: its cards, or the column of the open pile. */
  private pileAt(x: number, y: number) {
    if (this.view !== 'works' || y < this.plotTop || y > this.plotBottom + 6) return -1;
    const open = this.piles[this.openPile];
    if (open && Math.abs(x - open.x) <= open.width / 2 + 10 && y >= open.openTop - 24) return this.openPile;
    return this.piles.findIndex(pile => Math.abs(x - pile.x) <= pile.width / 2 + 2 && y >= pile.top - 4);
  }

  private choosePile(base: number) {
    if (this.gesture?.kind === 'scrub') return this.gesture.pile;
    const { x, y, inside, type } = this.pointer;
    if (inside && type !== 'touch' && !this.dragging && y >= this.plotTop && y <= base + 6) {
      const open = this.piles[this.openPile];
      // An open column stays open over its own height, not over the empty plot above a short pile.
      if (open && Math.abs(x - open.x) <= open.width / 2 + 10 && y >= open.openTop - 24) return this.openPile;
      const found = this.piles.findIndex(pile =>
        Math.abs(x - pile.x) <= pile.width / 2 + 2 && y >= pile.top - 4);
      if (found >= 0) return found;
    }
    if (this.selected?.kind === 'work') return this.nodes[this.selected.index].pile;
    return -1;
  }

  private placePile(pile: Pile, base: number, card: number) {
    const n = pile.items.length;
    const visible = Math.min(n - 1, 18);
    const step = visible ? pile.rise / visible : 0;
    let frontTop = base;
    const distance = this.renderer.distance;
    const center = this.width / 2;
    pile.items.forEach((index, i) => {
      const node = this.nodes[index];
      const [w, h] = this.size(node, card);
      const layer = Math.min(i, visible);
      const bottom = i === 0 ? base : Math.min(base, frontTop - layer * step + h);
      if (i === 0) frontTop = base - h;
      node.tz = -layer * card * 0.22;
      // Perspective would lean every pile toward the middle of the screen and over its neighbours:
      // most of that lean is compensated, so piles rise straight and keep a hint of depth.
      const shrink = distance / (distance - node.tz);
      const x = pile.x + (i ? node.jitter * card * 0.06 : 0);
      node.tx = center + (x - center) * (1 + LEAN_COMPENSATION * (1 / shrink - 1));
      node.ty = bottom - h / 2;
      node.tw = w;
      node.th = h;
      node.talpha = i <= visible ? 1 : 0;
      node.tshade = Math.min(0.42, layer * 0.028);
      node.tdim = 0;
    });
  }

  /** An open pile shows every card at once when they all fit in the column. */
  private fitsOpen(pile: Pile, room: number, card: number) {
    if (pile.items.length === 1) return true;
    let total = 0;
    for (const index of pile.items) {
      total += this.size(this.nodes[index], card)[1] + 8;
      if (total > room) return false;
    }
    return true;
  }

  /** Every card of a short open pile, stacked from the bottom; the one under the pointer lifts. */
  private placeOpenPile(pile: Pile, base: number, room: number, card: number) {
    const n = pile.items.length;
    const sizes = pile.items.map(index => this.size(this.nodes[index], card));
    const gap = 8;
    const offsets: number[] = [];
    let sum = 0;
    for (const size of sizes) {
      offsets.push(sum);
      sum += size[1] + gap;
    }
    pile.openTop = base - (offsets[n - 1] + sizes[n - 1][1]);
    const { x, inside, type } = this.pointer;
    const scrubbing = this.gesture?.kind === 'scrub';
    // A finger would hide the card it points at: the card is read above the finger instead.
    const y = this.pointer.y - (scrubbing ? sizes[0][1] + 44 : 0);
    const pointerOver = scrubbing
      ? true
      : inside && type !== 'touch' && !this.dragging && Math.abs(x - pile.x) <= pile.width / 2 + 10 && y >= this.plotTop && y <= base + 6;
    const selected = this.selected?.kind === 'work' ? pile.items.indexOf(this.selected.index) : -1;
    let under = -1;
    if (pointerOver) {
      const from = base - y;
      under = offsets.findLastIndex(offset => offset <= from);
      if (under >= 0 && from > offsets[under] + sizes[under][1]) under = -1;
    }
    void room;
    const focus = under >= 0 ? under : selected;
    pile.items.forEach((index, i) => {
      const node = this.nodes[index];
      const [w, h] = sizes[i];
      node.tx = pile.x;
      node.ty = base - offsets[i] - h / 2;
      node.tz = i === focus ? card * 0.5 + 30 : 4 - i * 0.01;
      node.tw = w;
      node.th = h;
      node.talpha = 1;
      node.tshade = 0;
      node.tdim = 0;
    });
    this.pulled = focus >= 0 ? pile.items[focus] : -1;
    if (under >= 0) this.hover = { kind: 'work', index: pile.items[under] };
  }

  /**
   * A pile as a wheel seen from the side: one work faces the viewer at the middle of the column,
   * the others turn away above and below it, smaller, darker and further back. The pointer turns
   * the wheel by its movement (and on its own near the edges), so a long pile is read one work
   * at a time whatever its size; a finger drags it, with momentum.
   */
  private placeDrum(pile: Pile, p: number, base: number, room: number, card: number, active: boolean, dt: number) {
    const n = pile.items.length;
    pile.mode = 'drum';
    // Room is left at the top for the counter, under the names of the centuries.
    const radius = Math.max(24, (room - card) / 2 - 8);
    const middle = base - room / 2;
    const top = middle - radius - card * 0.45;
    pile.openTop = top;
    pile.top = top;
    const step = clamp(0.42 * card / radius, 0.07, 0.7);

    // Input.
    const { x, y, inside, type } = this.pointer;
    let input = false;
    let edge = false;
    let pointed = false;
    const gesture = this.gesture;
    const selected = this.selected?.kind === 'work' ? pile.items.indexOf(this.selected.index) : -1;
    if (gesture?.kind === 'scrub' && gesture.pile === p) {
      // The wheel follows the finger: sliding up brings the works below to the centre.
      pile.goal = clamp(gesture.startGoal + (y - gesture.startY) / TOUCH_STEP, 0, n - 1);
      input = true;
    } else if (active && inside && type !== 'touch' && !this.dragging
      && Math.abs(x - pile.x) <= pile.width / 2 + 10 && y >= top - 24 && y <= base + 6) {
      pointed = true;
      if (this.drumLast.pile === pile) {
        const dy = y - this.drumLast.y;
        // Moving up reads further into the pile, as hovering higher in a stack does.
        if (dy) {
          pile.goal = clamp(pile.goal - dy / MOUSE_STEP, 0, n - 1);
          input = true;
        }
      }
      this.drumLast = { pile, y };
      const zone = radius * 0.32;
      if (y < middle - radius + zone) {
        pile.goal = Math.min(n - 1, pile.goal + dt * EDGE_SPEED * clamp((middle - radius + zone - y) / zone, 0, 1));
        edge = input = true;
      } else if (y > middle + radius - zone) {
        pile.goal = Math.max(0, pile.goal - dt * EDGE_SPEED * clamp((y - (middle + radius - zone)) / zone, 0, 1));
        edge = input = true;
      }
    } else if (selected >= 0) {
      pile.goal = selected;
    }
    // At rest the wheel settles with one work exactly at the centre.
    const k = 1 - Math.exp(-dt * (this.reduceMotion ? 60 : 16));
    if (!input) pile.goal += (Math.round(pile.goal) - pile.goal) * Math.min(1, k * 1.4);
    pile.turn += (pile.goal - pile.turn) * k;
    if (Math.abs(pile.goal - pile.turn) < 0.002) pile.turn = pile.goal;
    pile.center = clamp(Math.round(pile.turn), 0, n - 1);

    // Placement.
    const distance = this.renderer.distance;
    const centerX = this.width / 2;
    const boost = this.large ? 0.12 : 0.22;
    const order: { index: number; c: number }[] = [];
    pile.items.forEach((index, i) => {
      const node = this.nodes[index];
      const theta = (i - pile.turn) * step;
      const c = Math.cos(clamp(theta, -Math.PI / 2, Math.PI / 2));
      const near = Math.max(0, 1 - Math.abs(i - pile.turn));
      const scale = (0.5 + 0.5 * c) * (1 + boost * near);
      const [w, h] = this.size(node, card);
      node.tw = w * scale;
      node.th = h * scale;
      node.ty = middle - radius * Math.sin(clamp(theta, -Math.PI / 2, Math.PI / 2));
      node.tz = -radius * (1 - c) * 0.9 + near * 24;
      const shrink = distance / (distance - node.tz);
      node.tx = centerX + (pile.x - centerX) * (1 + LEAN_COMPENSATION * (1 / shrink - 1));
      node.talpha = clamp((1.5 - Math.abs(theta)) / 0.35, 0, 1);
      node.tshade = (1 - c) * 0.55;
      node.tdim = 0;
      if (node.talpha > 0) order.push({ index, c });
    });
    pile.order = order.sort((a, b) => a.c - b.c).map(item => item.index);
    const centered = pile.items[pile.center];
    if (pointed || (gesture?.kind === 'scrub' && gesture.pile === p)) this.hover = { kind: 'work', index: centered };
    return { turning: edge || pile.turn !== pile.goal || Math.abs(pile.goal - Math.round(pile.goal)) > 0.002, pointed };
  }

  private emitWorks(now: number, card: number) {
    const { card: paper, line, accent } = this.palette;
    this.workOrder = [];
    const open = this.piles[this.openPile];
    const emit = (index: number, front: boolean, layer: number) => {
      const node = this.nodes[index];
      if (node.alpha < 0.01) {
        node.rect = null;
        return;
      }
      const sprite = this.sprite();
      sprite.x = node.x;
      sprite.y = this.height - node.y;
      sprite.z = node.z;
      sprite.w = node.w;
      sprite.h = node.h;
      sprite.alpha = node.alpha;
      sprite.shade = node.shade;
      sprite.dim = node.dim;
      sprite.radius = Math.min(6, node.w * 0.06);
      const movement = node.work.movements[0];
      const color = movement ? this.movementRgb.get(movement)! : mix(this.palette.subtle, line, 0.35);
      const selected = this.selected?.kind === 'work' && this.selected.index === index;
      const hovered = this.hover?.kind === 'work' && this.hover.index === index;
      sprite.fill = movement ? mix(paper, color, 0.18) : paper;
      sprite.stroke = selected || hovered ? accent : node.work.inherited ? mix(color, paper, 0.45) : color;
      sprite.strokeWidth = selected ? 3.5 : hovered ? 3 : clamp(node.w * 0.028, 1.2, 3.2) * (node.work.inherited ? 0.65 : 1);
      // Shadows of a hundred thin layers would add up to a dark smear: open piles keep only a hint.
      const pile = this.piles[node.pile];
      const opened = pile?.mode === 'natural' || pile?.mode === 'drum';
      sprite.shadow = layer === 0 || index === this.pulled ? 1 : opened ? (pile.mode === 'drum' ? 0.25 : 0) : 0.35;
      const projected = this.renderer.project(node.x, this.height - node.y, node.z);
      const size = node.h * projected.scale;
      const picture = size >= 20 && (layer <= 4 || opened)
        ? this.textures.get(node.url, size * (front ? 3 : 1) + (index === this.pulled ? 5000 : 0) - Math.abs(projected.x - this.width / 2) * 0.05)
        : undefined;
      if (picture) {
        sprite.uv = picture.uv;
        sprite.image = clamp((now - picture.loadedAt) / 240, 0, 1);
        if (sprite.image < 1) this.textureMotion = true;
      }
      const rect = {
        x: projected.x - node.w * projected.scale / 2, y: projected.y - node.h * projected.scale / 2,
        w: node.w * projected.scale, h: node.h * projected.scale,
      };
      node.rect = rect;
      this.workOrder.push(index);
      // Hit regions follow the drawing order; the open pile uses its own pointer mapping.
      if (front || index === this.pulled) this.hits.push({ rect, target: { kind: 'work', index } });
    };

    for (let p = 0; p < this.piles.length; p++) {
      const pile = this.piles[p];
      if (pile.x < -card * 2 || pile.x > this.width + card * 2) {
        for (const index of pile.items) this.nodes[index].rect = null;
        continue;
      }
      if (pile.mode === 'drum') {
        this.emitDrum(pile, card, emit);
        continue;
      }
      if (pile.mode === 'natural') continue;
      let top: Anchor | null = null;
      let left = Infinity;
      let right = -Infinity;
      for (let i = Math.min(pile.items.length - 1, 18); i >= 0; i--) {
        emit(pile.items[i], i === 0, i);
        const rect = this.nodes[pile.items[i]].rect;
        if (!rect) continue;
        if (!top || rect.y < top.y) top = rect;
        left = Math.min(left, rect.x);
        right = Math.max(right, rect.x + rect.w);
      }
      for (let i = 19; i < pile.items.length; i++) this.nodes[pile.items[i]].rect = null;
      const front = this.nodes[pile.items[0]];
      if (front.rect && top) {
        // The whole closed pile answers a tap with its front work (touch screens have no hover
        // to open it first); the front card's own box stays on top of the list.
        const area = { x: left, y: top.y, w: right - left, h: front.rect.y + front.rect.h - top.y };
        this.hits.splice(this.hits.length - 1, 0, { rect: area, target: { kind: 'work', index: front.index } });
      }
      if (front.rect) this.pileLabels(pile, front, card, top ?? front.rect);
    }
    if (open?.mode === 'natural') {
      for (let i = open.items.length - 1; i >= 0; i--) {
        if (open.items[i] !== this.pulled) emit(open.items[i], false, 1);
      }
      if (this.pulled >= 0) emit(this.pulled, true, 0);
      // The whole open column belongs to the pile: hovering anywhere in it picks a layer.
      const pulled = this.pulled >= 0 ? this.nodes[this.pulled] : null;
      if (pulled?.rect) this.pileLabels(open, pulled, card, pulled.rect, true);
    }
  }

  private emitDrum(pile: Pile, card: number, emit: (index: number, front: boolean, layer: number) => void) {
    const centered = pile.items[pile.center];
    for (const index of pile.order) {
      if (index !== centered) this.nodes[index].rect = null;
    }
    for (const index of pile.order) {
      const front = index === centered;
      emit(index, front, front ? 0 : 1);
      const rect = this.nodes[index].rect;
      // The centre work opens; any other visible one is turned to the centre by a click.
      if (rect && !front) this.hits.push({ rect, target: { kind: 'work', index }, action: 'turn' });
    }
    for (const index of pile.items) if (!pile.order.includes(index)) this.nodes[index].rect = null;
    const node = this.nodes[centered];
    if (!node?.rect) return;
    const n = pile.items.length;
    if (n > 1 && card >= 34) {
      this.text({
        text: `${pile.center + 1} / ${n}`, x: pile.x, y: pile.top - 6,
        size: 11, color: this.palette.muted, align: 'center', weight: 600, shadow: true,
      });
    }
    // The caption of the centre work sits under the column, where the stacks carry theirs.
    const base = this.plotBottom - 2 - (this.titleWidth ? 34 : 0);
    this.labels.push({
      title: node.work.title, subtitle: node.work.artistName ?? '', x: pile.x, y: base + 4,
      maxWidth: this.titleWidth >= 60 ? this.titleWidth : Math.max(180, card + 40), box: !this.titleWidth,
    });
  }

  private pileLabels(pile: Pile, front: WorkNode, card: number, top: Anchor, open = false) {
    const rect = front.rect!;
    const n = pile.items.length;
    if (n > 1 && card >= 34 && !open) {
      this.text({
        text: n > 999 ? '999+' : String(n), x: top.x + top.w / 2, y: top.y - 7,
        size: 11, color: this.palette.muted, align: 'center', weight: 600, shadow: true,
      });
    }
    // Front cards carry their caption when there is room for it; the layer pulled out of an open
    // pile always does, on a small plate since it lies over the other layers.
    const caption = (maxWidth: number, box: boolean) => this.labels.push({
      title: front.work.title, subtitle: front.work.artistName ?? '',
      x: rect.x + rect.w / 2, y: rect.y + rect.h + 4, maxWidth, box,
    });
    if (open) caption(Math.max(180, rect.w + 40), true);
    else if (this.titleWidth >= 60 && front.dim < 0.5) caption(this.titleWidth, false);
  }

  /* Artists ----------------------------------------------------------------------------------- */

  private layoutArtists(dt: number, now: number): boolean {
    const { card: paper, line, accent } = this.palette;
    const bottom = this.plotBottom;
    const height = bottom - this.plotTop - 14;
    const lanes = this.laneCount;
    const unit = height / lanes;
    const readable = this.compact ? 24 : 30;
    const pointerIn = this.pointer.inside && !this.dragging && this.pointer.y > this.plotTop && this.pointer.y < bottom;
    const selected = this.selected?.kind === 'artist' ? this.artistNodes[this.selected.index] : null;
    let focus: number | null = null;
    if (pointerIn) focus = clamp(bottom - this.pointer.y, 0, height);
    else if (selected) focus = (selected.lane + 0.5) * unit;
    const wanted = unit >= readable || focus === null ? 0 : readable / unit - 1;
    const k = 1 - Math.exp(-dt * 12);
    const before = this.fishStrength;
    this.fishStrength += (wanted - this.fishStrength) * k;
    if (Math.abs(this.fishStrength - wanted) < 0.01) this.fishStrength = wanted;
    this.fishFocus = focus ?? this.fishFocus;
    const laneHeight = unit >= readable ? Math.min(unit, 40) : unit;
    const edge = (lane: number) => unit >= readable
      ? lane * laneHeight
      : fisheye(lane * unit, this.fishFocus, height, this.fishStrength);

    if (pointerIn && this.pointer.type !== 'touch') {
      const lane = Math.floor((bottom - this.pointer.y) / (unit >= readable ? laneHeight : unit));
      const year = this.xToYear(this.pointer.x);
      const tolerance = 8 / this.pxPerYear;
      const candidates = this.artistNodes.filter(node => node.lane === lane
        && node.artist.start! - tolerance <= year && node.artist.end! + tolerance >= year);
      this.hover = candidates[0] ? { kind: 'artist', index: candidates[0].index } : null;
    }

    const left = this.xToYear(-40);
    const right = this.xToYear(this.width + 40);
    const deferred: ArtistNode[] = [];
    for (const node of this.artistNodes) {
      const { artist } = node;
      if (artist.end! < left || artist.start! > right) {
        node.rect = null;
        continue;
      }
      const highlighted = (this.hover?.kind === 'artist' && this.hover.index === node.index)
        || (selected?.index === node.index);
      if (highlighted) {
        deferred.push(node);
        continue;
      }
      this.emitArtist(node, bottom, edge, now, paper, line, accent);
    }
    for (const node of deferred) this.emitArtist(node, bottom, edge, now, paper, line, accent);
    return this.fishStrength !== before;
  }
  private fishFocus = 0;

  private emitArtist(
    node: ArtistNode, bottom: number, edge: (lane: number) => number, now: number,
    paper: Rgb, line: Rgb, accent: Rgb,
  ) {
    const { artist } = node;
    const top = bottom - edge(node.lane + 1);
    const laneHeight = edge(node.lane + 1) - edge(node.lane);
    const h = Math.max(1.5, laneHeight * 0.74);
    const y = top + (laneHeight - h) / 2;
    const x0 = this.yearToX(artist.start!);
    const x1 = this.yearToX(artist.end!);
    const w = Math.max(3, x1 - x0);
    const color = artist.movements[0] ? this.movementRgb.get(artist.movements[0])! : mix(this.palette.subtle, line, 0.35);
    const selected = this.selected?.kind === 'artist' && this.selected.index === node.index;
    const hovered = this.hover?.kind === 'artist' && this.hover.index === node.index;
    const dim = this.matchesArtist(artist) ? 0 : 0.85;
    const fade = Math.min(w * 0.45, 70);
    // Thin bars are only colour; once they are tall enough for a name they become light labels.
    const strength = h >= 12 ? (this.palette.dark ? 0.32 : 0.26) : h >= 8 ? 0.5 : 0.78;
    this.rect(x0, y, w, h, mix(paper, color, strength), 1, {
      stroke: selected || hovered ? accent : color,
      strokeWidth: selected || hovered ? 2.2 : h > 8 ? 1.3 : 0,
      radius: h / 2,
      dim,
      shadow: hovered || selected ? 0.8 : 0,
      fadeLeft: artist.estimated === 'start' || artist.estimated === 'both' ? fade : 0,
      fadeRight: artist.estimated === 'end' || artist.estimated === 'both' ? fade : 0,
      z: hovered || selected ? 2 : 0,
    });
    node.rect = { x: x0, y, w, h };
    this.hits.push({ rect: { x: x0 - 4, y: y - 2, w: w + 8, h: h + 4 }, target: { kind: 'artist', index: node.index } });
    if (h < 12) return;
    let textX = Math.max(x0 + h / 2, 6);
    if (artist.photo && h >= 18) {
      const size = h - 4;
      const cx = Math.max(x0 + 2 + size / 2, Math.min(4 + size / 2, x1 - size / 2 - 2));
      const picture = this.textures.get(artist.photo, h * 2);
      this.rect(cx - size / 2, y + 2, size, size, mix(paper, color, 0.4), 1, {
        radius: size / 2, dim, uv: picture?.uv ?? null,
        image: picture ? clamp((now - picture.loadedAt) / 240, 0, 1) : 0,
        z: hovered || selected ? 2.1 : 0.1,
      });
      if (picture && now - picture.loadedAt < 240) this.textureMotion = true;
      textX = cx + size / 2 + 7;
    }
    const room = x1 - textX - 8;
    if (room < 28) return;
    const size = clamp(h * 0.5, 10.5, 14);
    this.text({
      text: artist.name, x: textX, y: y + h / 2 + size * 0.36, size, maxWidth: room,
      color: this.palette.text, alpha: dim ? 0.35 : 1, weight: hovered || selected ? 700 : 600,
    });
  }

  /* Movements ---------------------------------------------------------------------------------- */

  private isUmbrella(item: Movement) {
    return MOVEMENTS.some(other => other.parent === item.id);
  }

  private layoutMovements() {
    const { card: paper, accent, text, muted } = this.palette;
    const theme = this.palette.dark ? 'dark' : 'light';
    const totalRows = this.familyRows.reduce((sum, rows) => sum + rows, 0);
    const familyGap = this.compact ? 20 : 26;
    const available = this.plotBottom - this.plotTop - 18 - familyGap * (FAMILIES.length - 1);
    const row = Math.min(this.compact ? 30 : 40, available / totalRows);
    let y = this.plotTop + 18 + Math.max(0, (available - totalRows * row) / 2);
    FAMILIES.forEach((family, f) => {
      const members = MOVEMENTS.filter(item => item.family === family.id);
      const start = Math.min(...members.map(item => item.start));
      const end = Math.min(2026, Math.max(...members.map(item => item.end)));
      const height = this.familyRows[f] * row;
      const x0 = this.yearToX(start) - 8;
      const x1 = this.yearToX(end) + 8;
      const tint = familyColor(family.id, theme);
      this.rect(x0, y - 4, x1 - x0, height + 8, mix(this.palette.bg, tint, this.palette.dark ? 0.12 : 0.08), 1, { radius: 10 });
      const labelX = clamp(x0 + 10, 8, Math.max(8, x1 - 160));
      if (x1 > 40 && x0 < this.width - 40) {
        this.text({ text: family.label.toUpperCase(), x: labelX, y: y - 9, size: 10, color: mix(muted, tint, 0.5), weight: 700 });
      }
      for (const item of members) {
        const place = this.movementRows.get(item.id)!;
        const top = y + place.row * row + row * 0.12;
        const h = row * 0.76;
        const left = this.yearToX(item.start);
        const right = this.yearToX(Math.min(item.end, 2026));
        if (right < -20 || left > this.width + 20) continue;
        const color = this.movementRgb.get(item.id)!;
        const umbrella = this.isUmbrella(item);
        const focused = this.focus?.kind === 'movement' && belongsTo(item.id, this.focus.id);
        const active = (this.lastHover?.kind === 'movement' && this.lastHover.id === item.id)
          || (this.selected?.kind === 'movement' && this.selected.id === item.id);
        this.rect(left, top, right - left, h, mix(paper, color, umbrella ? 0.12 : this.palette.dark ? 0.38 : 0.3), 1, {
          stroke: active ? accent : color, strokeWidth: active ? 2.4 : umbrella ? 1 : 1.5, radius: Math.min(6, h / 2),
          dim: this.focus?.kind === 'movement' && !focused ? 0.6 : 0, shadow: active ? 0.8 : 0,
        });
        const rect = { x: left, y: top, w: right - left, h };
        this.hits.push({ rect, target: { kind: 'movement', id: item.id } });
        const textX = Math.max(left + 8, 8);
        const room = right - textX - 6;
        if (room > 36 && h >= 14) {
          const size = clamp(h * 0.42, 10.5, 14);
          const dates = `${item.start} – ${item.end >= 2026 ? 'aujourd’hui' : item.end}`;
          this.text({ text: item.label, x: textX, y: top + h / 2 + size * 0.36, size, color: text, weight: umbrella ? 600 : 700, maxWidth: room, alpha: umbrella ? 0.8 : 1 });
          this.context.font = `700 ${size}px "Source Sans 3", system-ui, sans-serif`;
          const used = this.context.measureText(item.label).width;
          if (room - used > 90) {
            this.text({ text: dates, x: textX + used + 10, y: top + h / 2 + size * 0.36, size: size - 1.5, color: muted, maxWidth: room - used - 10 });
          }
        }
      }
      y += height + familyGap;
    });
    if (this.pointer.inside && !this.dragging && this.pointer.type !== 'touch' && this.pointer.y < this.plotBottom) {
      const hit = this.hitTest(this.pointer);
      if (hit?.target.kind === 'movement') this.hover = hit.target;
    }
  }

  /* Bands, axis, overview --------------------------------------------------------------------- */

  private get laneHeight() {
    // Tall enough everywhere for the movement's name inside its bar.
    return this.compact ? 11 : 12;
  }

  private drawStrip() {
    const laneHeight = this.laneHeight;
    const { card: paper, accent, text } = this.palette;
    let hovered: Target | null = null;
    for (const item of MOVEMENTS) {
      const lane = this.stripLanes.get(item.id)!;
      const left = this.yearToX(item.start);
      const right = this.yearToX(Math.min(item.end, 2026));
      if (right < 0 || left > this.width) continue;
      const y = this.stripTop + 3 + lane * laneHeight;
      const color = this.movementRgb.get(item.id)!;
      const focused = this.focus?.kind === 'movement' && belongsTo(item.id, this.focus.id);
      const umbrella = this.isUmbrella(item);
      const rect = { x: left, y, w: right - left, h: laneHeight - 2 };
      this.hits.push({ rect: { ...rect, y: rect.y - 1, h: rect.h + 2 }, target: { kind: 'movement', id: item.id }, action: 'focus' });
      const pointed = this.pointer.inside && !this.dragging && this.pointer.x >= rect.x && this.pointer.x <= rect.x + rect.w
        && this.pointer.y >= rect.y - 1 && this.pointer.y <= rect.y + rect.h + 1;
      if (pointed) hovered = { kind: 'movement', id: item.id };
      this.rect(left, y, right - left, laneHeight - 2, umbrella ? mix(paper, color, 0.35) : color, 1, {
        radius: 3, dim: this.focus?.kind === 'movement' && !focused ? 0.7 : 0,
        stroke: pointed || focused ? accent : undefined, strokeWidth: pointed ? 1.5 : focused ? 1.2 : 0,
      });
      const visibleLeft = Math.max(left, 0) + 4;
      const room = Math.min(right, this.width) - visibleLeft - 4;
      if (room > (this.compact ? 40 : 60)) {
        this.text({
          text: item.label.replace(/^Art (de la |des |du )?/, ''), x: visibleLeft, y: y + laneHeight - (this.compact ? 3.3 : 3.6), size: this.compact ? 8.5 : 9.5,
          color: umbrella ? text : this.palette.dark ? [0.08, 0.07, 0.06] : [1, 0.99, 0.97], weight: 700, maxWidth: room,
          alpha: this.focus?.kind === 'movement' && !focused ? 0.4 : 0.95,
        });
      }
    }
    if (hovered && this.pointer.type !== 'touch' && this.pointer.y >= this.stripTop) this.hover = hovered;
  }

  private drawEras() {
    const { panel, bg, muted, line } = this.palette;
    const top = this.eraTop;
    const height = this.axisTop - top;
    const primary = ERAS.filter(era => era.level === 0);
    primary.forEach((era, i) => {
      const left = Math.max(this.yearToX(era.start), -2);
      const right = Math.min(this.yearToX(era.end), this.width + 2);
      if (right <= left) return;
      this.rect(left, top, right - left, height, i % 2 ? panel : mix(bg, panel, 0.45), 1);
      this.rect(Math.round(this.yearToX(era.start)) - 0.5, top, 1, height, line, 0.9);
      const subs = ERAS.filter(sub => sub.level === 1 && sub.start >= era.start && sub.end <= era.end);
      const detailed = subs.length && subs.every(sub => (sub.end - sub.start) * this.pxPerYear > 120);
      const labels = detailed ? subs : [era];
      for (const label of labels) {
        const l = Math.max(this.yearToX(label.start), 0);
        const r = Math.min(this.yearToX(label.end), this.width);
        if (label !== era) this.rect(Math.round(this.yearToX(label.start)) - 0.5, top + 4, 1, height - 8, line, 0.7);
        if (r - l < 60) continue;
        this.text({ text: label.label, x: (l + r) / 2, y: top + height / 2 + 3.6, size: 10, color: muted, align: 'center', weight: 600, maxWidth: r - l - 8 });
      }
    });
  }

  private drawAxis() {
    const { line, muted, text } = this.palette;
    this.rect(0, this.axisTop, this.width, 1, line, 1);
    const step = tickStep(this.pxPerYear, this.compact ? 56 : 72);
    const minor = step >= 10 ? step / 5 : step >= 2 ? step / 2 : 0;
    const first = Math.floor(this.xToYear(0) / step) * step;
    const last = this.xToYear(this.width);
    if (minor && minor * this.pxPerYear >= 7) {
      for (let year = Math.floor(this.xToYear(0) / minor) * minor; year <= last; year += minor) {
        this.rect(Math.round(this.yearToX(year)) - 0.5, this.axisTop + 1, 1, 4, line, 1);
      }
    }
    for (let year = first; year <= last; year += step) {
      const x = this.yearToX(year);
      this.rect(Math.round(x) - 0.5, this.axisTop + 1, 1, 7, muted, 0.8);
      this.text({ text: String(year), x, y: this.axisTop + 18, size: 11, color: year % 100 === 0 ? text : muted, align: 'center', weight: year % 100 === 0 ? 700 : 500 });
    }
  }

  private drawOverview() {
    const { line, accent, bg, panel, subtle } = this.palette;
    const theme = this.palette.dark ? 'dark' : 'light';
    const top = this.overviewTop;
    const height = this.height - top;
    this.rect(0, top, this.width, height, mix(bg, panel, 0.7), 1);
    this.rect(0, top, this.width, 1, line, 1);
    const histogram = this.histograms[this.view === 'artists' ? 'artists' : 'works'];
    const max = Math.max(1, ...histogram.bins.map(bin => bin.reduce((sum, part) => sum + part.count, 0)));
    const extent = this.extent;
    const barWidth = Math.max(1, (this.width - 24) * histogram.size / (extent.end - extent.start) - 0.6);
    const chart = height - 10;
    histogram.bins.forEach((bin, i) => {
      const total = bin.reduce((sum, part) => sum + part.count, 0);
      if (!total) return;
      const x = this.overviewX(histogram.start + i * histogram.size);
      if (x < 0) return;
      let y = this.height - 4;
      const scale = Math.sqrt(total / max) * chart / total;
      for (const part of bin) {
        if (!part.count) continue;
        const h = part.count * scale;
        const color = part.family >= 0 && part.family < FAMILIES.length ? familyColor(FAMILIES[part.family].id, theme) : subtle;
        this.rect(x, y - h, barWidth, h, color, 0.85);
        y -= h;
      }
    });
    for (const era of ERAS.filter(item => item.level === 0 && item.start > extent.start)) {
      const x = this.overviewX(era.start);
      this.rect(Math.round(x) - 0.5, top + 3, 1, height - 6, line, 1);
    }
    const left = this.overviewX(this.camera.center - this.camera.span / 2);
    const right = this.overviewX(this.camera.center + this.camera.span / 2);
    const w = Math.max(4, right - left);
    this.rect(left - (w - (right - left)) / 2, top + 2, w, height - 4, accent, 0.1, { stroke: accent, strokeWidth: 1.5, radius: 4 });
    const every = extent.end - extent.start > 1000 ? 500 : 100;
    for (let year = Math.ceil((extent.start + 1) / every) * every; year < extent.end; year += every) {
      this.text({ text: String(year), x: this.overviewX(year) + 3, y: top + 11, size: 9, color: subtle, alpha: 0.9 });
    }
  }

  /* Text --------------------------------------------------------------------------------------- */

  private paintTexts() {
    const context = this.context;
    context.clearRect(0, 0, this.width, this.height);
    context.textBaseline = 'alphabetic';
    for (const item of this.texts) {
      const family = item.family === 'display' ? '"Cormorant Garamond", Georgia, serif' : '"Source Sans 3", system-ui, sans-serif';
      context.font = `${item.weight ?? 500} ${item.size}px ${family}`;
      context.textAlign = item.align ?? 'left';
      let text = item.text;
      if (item.maxWidth && context.measureText(text).width > item.maxWidth) {
        while (text.length > 1 && context.measureText(`${text}…`).width > item.maxWidth) text = text.slice(0, -1);
        text = `${text.trimEnd()}…`;
        if (text.length < 3) continue;
      }
      if (item.shadow) {
        context.lineWidth = 3;
        context.strokeStyle = css(this.palette.bg, 0.85);
        context.lineJoin = 'round';
        context.strokeText(text, item.x, item.y);
      }
      context.fillStyle = css(item.color, item.alpha ?? 1);
      context.fillText(text, item.x, item.y);
    }
    for (const label of this.labels) this.paintLabel(label);
  }

  private paintLabel(label: Label) {
    const context = this.context;
    const ui = '"Source Sans 3", system-ui, sans-serif';
    const fit = (text: string, font: string) => {
      context.font = font;
      if (context.measureText(text).width <= label.maxWidth) return text;
      let short = text;
      while (short.length > 1 && context.measureText(`${short}…`).width > label.maxWidth) short = short.slice(0, -1);
      return `${short.trimEnd()}…`;
    };
    const titleFont = `600 12px ${ui}`;
    const subtitleFont = `500 11px ${ui}`;
    const title = fit(label.title, titleFont);
    const subtitle = label.subtitle ? fit(label.subtitle, subtitleFont) : '';
    context.font = titleFont;
    let width = context.measureText(title).width;
    context.font = subtitleFont;
    if (subtitle) width = Math.max(width, context.measureText(subtitle).width);
    const height = subtitle ? 31 : 17;
    // A plate stays inside the stage; plain captions of piles cut by the edge are cut with them.
    const x = label.box ? clamp(label.x, width / 2 + 8, this.width - width / 2 - 8) : label.x;
    context.textAlign = 'center';
    if (label.box) {
      context.beginPath();
      context.roundRect(x - width / 2 - 7, label.y - 2, width + 14, height + 4, 5);
      context.fillStyle = css(this.palette.card, 0.95);
      context.fill();
      context.lineWidth = 1;
      context.strokeStyle = css(this.palette.line, 1);
      context.stroke();
    } else {
      context.lineWidth = 3;
      context.lineJoin = 'round';
      context.strokeStyle = css(this.palette.bg, 0.85);
      context.font = titleFont;
      context.strokeText(title, x, label.y + 11);
      if (subtitle) {
        context.font = subtitleFont;
        context.strokeText(subtitle, x, label.y + 25);
      }
    }
    context.font = titleFont;
    context.fillStyle = css(this.palette.text, 1);
    context.fillText(title, x, label.y + 11);
    if (subtitle) {
      context.font = subtitleFont;
      context.fillStyle = css(this.palette.muted, 1);
      context.fillText(subtitle, x, label.y + 25);
    }
  }
}
