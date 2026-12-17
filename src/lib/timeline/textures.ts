import type { Renderer } from './renderer.ts';

export type Picture = {
  slot: number;
  uv: number[];
  /** Width / height of the original image. */
  aspect: number;
  loadedAt: number;
  lastUsed: number;
};

type Wish = { url: string; priority: number };

const CONCURRENCY = 6;

/**
 * Loads thumbnails on demand into the renderer’s atlas. Only what is on screen and large enough is
 * requested, the most visible first; the least recently drawn images give their slot back.
 */
export class TextureCache {
  private readonly pictures = new Map<string, Picture>();
  private readonly failed = new Set<string>();
  private readonly loading = new Set<string>();
  private readonly owners: (string | null)[];
  private wishes: Wish[] = [];
  private frame = 0;

  constructor(private readonly renderer: Renderer, private readonly onChange: () => void) {
    const columns = renderer.atlasSize / renderer.slotSize;
    this.owners = Array.from({ length: columns * columns }, () => null);
  }

  /** Starts a frame: wishes from the previous frame are replaced. */
  begin() {
    this.frame++;
    this.wishes = [];
  }

  /** Returns the picture if ready, and records the wish otherwise. */
  get(url: string, priority: number): Picture | undefined {
    const picture = this.pictures.get(url);
    if (picture) {
      picture.lastUsed = this.frame;
      return picture;
    }
    if (!this.failed.has(url) && !this.loading.has(url)) this.wishes.push({ url, priority });
    return undefined;
  }

  /** Known aspect ratio, even for an image that has since left the atlas. */
  aspect(url: string) {
    return this.aspects.get(url);
  }
  private readonly aspects = new Map<string, number>();

  get busy() {
    return this.loading.size > 0;
  }

  /** Starts the most wanted downloads. */
  pump() {
    if (this.loading.size >= CONCURRENCY || !this.wishes.length) return;
    this.wishes.sort((a, b) => b.priority - a.priority);
    for (const wish of this.wishes) {
      if (this.loading.size >= CONCURRENCY) break;
      if (this.loading.has(wish.url)) continue;
      void this.load(wish.url);
    }
  }

  private freeSlot(): number {
    const empty = this.owners.indexOf(null);
    if (empty >= 0) return empty;
    let oldest: Picture | undefined;
    let oldestUrl = '';
    for (const [url, picture] of this.pictures) {
      if (picture.lastUsed >= this.frame - 1) continue;
      if (!oldest || picture.lastUsed < oldest.lastUsed) {
        oldest = picture;
        oldestUrl = url;
      }
    }
    if (!oldest) return -1;
    this.pictures.delete(oldestUrl);
    this.owners[oldest.slot] = null;
    return oldest.slot;
  }

  private async load(url: string) {
    this.loading.add(url);
    try {
      const response = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!response.ok) throw new Error(String(response.status));
      const decoded = await createImageBitmap(await response.blob());
      const size = this.renderer.slotSize;
      const scale = Math.min(1, size / Math.max(decoded.width, decoded.height));
      const width = Math.max(1, Math.round(decoded.width * scale));
      const height = Math.max(1, Math.round(decoded.height * scale));
      const bitmap = scale < 1
        ? await createImageBitmap(decoded, { resizeWidth: width, resizeHeight: height, resizeQuality: 'high' })
        : decoded;
      const aspect = decoded.width / decoded.height;
      this.aspects.set(url, aspect);
      try {
        // Every slot may be in use this very frame: the picture waits for a later request.
        const slot = this.freeSlot();
        if (slot >= 0) {
          this.renderer.upload(bitmap, slot);
          this.owners[slot] = url;
          this.pictures.set(url, {
            slot, aspect, uv: this.renderer.slotUv(slot, width, height),
            loadedAt: performance.now(), lastUsed: this.frame,
          });
        }
      } finally {
        if (bitmap !== decoded) bitmap.close();
        decoded.close();
      }
    } catch {
      // Cross-origin portraits are refused outside the production origin: keep the placeholder.
      this.failed.add(url);
    } finally {
      this.loading.delete(url);
      this.onChange();
    }
  }
}
