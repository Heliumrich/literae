import { clampWindow, span, zoom, type WindowYears } from './model';

type Options = {
  domain: WindowYears;
  range: WindowYears;
  move: (next: WindowYears) => void;
};

/** Horizontal swipes and two-finger pinches leave vertical page scrolling native. */
export function gestures(node: HTMLElement, options: Options) {
  const points = new Map<number, number>();
  const controller = new AbortController();
  const { signal } = controller;
  let initial: WindowYears;
  let origin = 0;
  let distance = 0;
  let dragged = false;
  let wheel = 0;

  function reset() {
    const [a, b = a] = points.values();
    origin = (a + b) / 2;
    distance = Math.abs(a - b);
    initial = options.range;
  }

  node.addEventListener('pointerdown', event => {
    if (event.button !== 0 || points.size >= 2) return;
    if (!points.size) dragged = false;
    points.set(event.pointerId, event.clientX);
    reset();
  }, { signal });

  node.addEventListener('pointermove', event => {
    if (!points.has(event.pointerId)) return;
    points.set(event.pointerId, event.clientX);
    const [a, b = a] = points.values();
    const delta = (a + b) / 2 - origin;
    if (!dragged && points.size === 1 && Math.abs(delta) < 6) return;
    dragged = true;
    node.setPointerCapture(event.pointerId);
    const { left, width } = node.getBoundingClientRect();
    const anchor = (origin - left) / width;
    const size = distance ? Math.max(1, span(initial) * distance / Math.max(1, Math.abs(a - b))) : span(initial);
    const start = initial.from + anchor * (span(initial) - size) - delta / width * size;
    options.move(clampWindow(options.domain, start, size));
  }, { signal });

  function release(event: PointerEvent) {
    if (points.delete(event.pointerId) && points.size) reset();
  }
  window.addEventListener('pointerup', release, { signal });
  window.addEventListener('pointercancel', release, { signal });
  node.addEventListener('click', event => {
    if (dragged && event.detail) {
      event.preventDefault();
      event.stopPropagation();
    }
  }, { capture: true, signal });

  node.addEventListener('wheel', event => {
    if (event.metaKey) return;
    const { range, domain, move } = options;
    const delta = event.deltaY * (event.deltaMode ? 16 : 1);
    if (Math.abs(event.deltaX) > Math.abs(delta)) {
      event.preventDefault();
      move(clampWindow(domain, range.from + span(range) * event.deltaX / node.clientWidth, span(range)));
      return;
    }
    // Leave the stack's native vertical scrolling intact.
    if (!event.ctrlKey && (event.target as Element).closest('[data-stack]')) return;
    if (delta > 0 && span(range) === span(domain) && !event.ctrlKey) return;
    event.preventDefault();
    // A change of direction should respond immediately, even at maximum zoom.
    wheel = wheel * delta < 0 ? delta : wheel + delta;
    if (Math.abs(wheel) < 12) return;
    const { left, width } = node.getBoundingClientRect();
    const anchor = (event.clientX - left) / width;
    const factor = Math.exp(Math.max(-0.7, Math.min(0.7, wheel * 0.004)));
    const next = zoom(domain, range, factor, anchor);
    if (span(next) === span(range)) return;
    wheel = 0;
    move(next);
  }, { passive: false, signal });

  return {
    update(next: Options) { options = next; },
    destroy() { controller.abort(); },
  };
}
