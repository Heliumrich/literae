const HIGH_WATER = 10;
const LOW_WATER = 5;

type Result<T> = { value: T | undefined } | { error: unknown };

export function prefetchSpeech<Text, Audio>(
  iterator: Iterator<Text> | AsyncIterator<Text>,
  workers: number,
  signal: AbortSignal,
  synthesize: (text: Text, slot: number, first: boolean) => Promise<Audio>,
  reserve?: { max: number; refillAt: number },
) {
  const queue: { promise: Promise<Result<Audio>>; ready: boolean }[] = [];
  const running = new Set<number>();
  let read = Promise.resolve();
  let exhausted = false;
  let first = true;
  let limit = workers;
  let filling = true;
  const maxQueued = reserve?.max ?? HIGH_WATER;

  function enqueue(slot: number) {
    running.add(slot);
    const entry = { ready: false, promise: prepare() };
    queue.push(entry);
    void entry.promise.then(result => {
      entry.ready = true;
      running.delete(slot);
      if ('error' in result) exhausted = true;
      fill();
    });

    async function prepare(): Promise<Result<Audio>> {
      // EPUB sections come from an async iterator. Pull them in order while
      // letting different workers synthesize the resulting text concurrently.
      const input = read.then(() => exhausted || signal.aborted ? undefined : iterator.next());
      read = input.then(() => {}, () => {});
      try {
        const next = await input;
        if (!next || next.done || signal.aborted) {
          exhausted = true;
          return { value: undefined };
        }
        const isFirst = first;
        first = false;
        return { value: await synthesize(next.value, slot, isFirst) };
      } catch (error) { return { error }; }
    }
  }

  function fill() {
    if (signal.aborted || exhausted) return;
    const ready = queue.filter(entry => entry.ready).length;
    if (reserve) {
      if (ready >= reserve.max) filling = false;
      if (ready <= reserve.refillAt) filling = true;
      if (!filling) return;
    }
    if (ready >= HIGH_WATER) limit = 1;
    if (ready <= LOW_WATER) limit = workers;
    for (let slot = 0; slot < limit && queue.length < maxQueued; slot++) {
      if (!running.has(slot)) enqueue(slot);
    }
  }

  fill();
  return {
    get ready() { return queue[0]?.ready ?? true; },
    async take() {
      const result = await queue[0]?.promise;
      queue.shift();
      fill();
      if (result && 'error' in result) throw result.error;
      return result?.value;
    },
  };
}
