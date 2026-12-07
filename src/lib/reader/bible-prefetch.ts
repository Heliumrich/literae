type Job = { run: () => Promise<void>; chapter: boolean; connected: boolean; visibleSince?: number };
const delay = 400;

/** One speculative load at a time, only while the trigger remains on screen. */
export class BiblePrefetch {
  private jobs = new Map<Element, Job>();
  private timer = 0;
  private running = false;
  private observer = typeof IntersectionObserver === 'undefined' ? undefined : new IntersectionObserver(entries => {
    for (const entry of entries) {
      const job = this.jobs.get(entry.target);
      if (job) job.visibleSince = entry.isIntersecting && entry.intersectionRatio > 0 ? job.visibleSince ?? performance.now() : undefined;
    }
    this.schedule();
  });

  constructor() { document.addEventListener('visibilitychange', this.schedule); }

  watch(element: Element, run: Job['run'], chapter = false) {
    if (!this.observer) return;
    this.jobs.set(element, { run, chapter, connected: element.isConnected });
    this.observer.observe(element);
  }

  forget(element: Element) {
    this.observer?.unobserve(element);
    this.jobs.delete(element);
  }

  private schedule = () => {
    clearTimeout(this.timer);
    if (this.running || document.hidden) return;
    let next: [Element, Job] | undefined;
    for (const [element, job] of this.jobs) {
      if ((job.connected && !element.isConnected) || (element.ownerDocument !== document && !element.ownerDocument.defaultView?.frameElement?.isConnected)) {
        this.forget(element);
        continue;
      }
      job.connected ||= element.isConnected;
      if (job.visibleSince === undefined) continue;
      if (!next || (job.chapter && !next[1].chapter)) next = [element, job];
    }
    if (!next) return;
    const [element, job] = next;
    const remaining = delay - (performance.now() - job.visibleSince!);
    if (remaining > 0) {
      this.timer = window.setTimeout(this.schedule, remaining);
      return;
    }
    this.forget(element);
    this.running = true;
    void job.run().catch(() => {}).finally(() => {
      this.running = false;
      this.schedule();
    });
  };

  destroy() {
    clearTimeout(this.timer);
    this.observer?.disconnect();
    this.jobs.clear();
    document.removeEventListener('visibilitychange', this.schedule);
  }
}
