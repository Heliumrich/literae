import { downloadSpeech } from './cache';
import { prefetchSpeech } from './prefetch';
import { SAMPLE_RATE, type SpeechSettings } from './models';
import { prepareSpeechInput } from './text';
import type { WorkerReply, WorkerRequest } from './speech.worker';

export type SpeechChunk = {
  text: string;
  marker?: string;
  pauseBefore?: number;
  position?: { href: string; start: number; end: number };
  onStart?: () => void;
};
export type SpeechChunks = Iterable<SpeechChunk> | AsyncIterable<SpeechChunk>;
export type SpeechState = { phase: 'idle' | 'loading' | 'playing' | 'paused' | 'error'; target?: string; marker?: string; message?: string };
type Request = Omit<WorkerRequest, 'id'>;
type WorkerSlot = { worker: Worker; pending?: { id: number; resolve(value: Float32Array): void; reject(error: Error): void } };

export const speechSupported = () => typeof AudioContext !== 'undefined'
  && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';

export class SpeechPlayer {
  private workers: (WorkerSlot | undefined)[] = [];
  private nextRequest = 0;
  private context?: AudioContext;
  private source?: AudioBufferSourceNode;
  private active?: AbortController;
  private replay?: (href: string, offset: number) => boolean;
  private state: SpeechState = { phase: 'idle' };

  constructor(
    private update: (state: SpeechState) => void,
    private log: (message: string) => void,
  ) {}

  private set(state: SpeechState) {
    this.state = state;
    this.update(state);
  }

  private request(index: number, request: Request) {
    if (!this.workers[index]) {
      const worker = request.settings.engine === 'reverb'
        ? new Worker(new URL('./speech-worker-reverb.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
      const slot: WorkerSlot = this.workers[index] = { worker };
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if (this.workers[index] !== slot) return;
        if ('log' in data) {
          this.log('Worker ' + (index + 1) + ' · ' + data.log);
          return;
        }
        const call = slot.pending;
        if (call?.id !== data.id) return;
        slot.pending = undefined;
        if ('samples' in data) {
          this.log('Synthèse #' + data.id + ' · tampon reçu (' + data.samples.length + ' échantillons)');
          call.resolve(data.samples);
        } else {
          this.log('Échec synthèse #' + data.id + ' · ' + data.error);
          call.reject(new Error(data.error));
        }
      };
      worker.onerror = event => {
        event.preventDefault();
        if (this.workers[index] !== slot) return;
        const error = event.message || 'Moteur audio indisponible';
        this.log('Erreur worker ' + (index + 1) + ' · ' + error);
        this.resetWorker(index, new Error(error));
      };
    }
    const slot = this.workers[index]!;
    const id = ++this.nextRequest;
    this.log('Synthèse #' + id + ' · envoyée au worker ' + (index + 1) + ' (' + request.text.length + ' caractères)');
    return new Promise<Float32Array>((resolve, reject) => {
      slot.pending = { id, resolve, reject };
      try { slot.worker.postMessage({ id, ...request } satisfies WorkerRequest); }
      catch (error) {
        slot.pending = undefined;
        reject(error);
      }
    });
  }

  private resetWorker(index: number, error: Error) {
    const slot = this.workers[index];
    this.workers[index] = undefined;
    slot?.worker.terminate();
    slot?.pending?.reject(error);
  }

  download(settings: SpeechSettings) {
    return downloadSpeech(settings);
  }

  stop() {
    this.replay = undefined;
    this.active?.abort();
    this.active = undefined;
    this.workers.forEach((slot, index) => {
      if (slot?.pending) this.resetWorker(index, new Error('Lecture arrêtée'));
    });
    this.source?.stop();
    this.source = undefined;
    this.set({ phase: 'idle' });
    if (this.context?.state === 'running') void this.context.suspend().catch(() => {});
  }

  replayRecent(href: string, offset: number) {
    return this.replay?.(href, offset) ?? false;
  }

  dispose() {
    this.stop();
    this.workers.forEach((_, index) => this.resetWorker(index, new Error('Lecture fermée')));
    if (this.context) void this.context.close().catch(() => {});
    this.context = undefined;
  }

  async togglePause() {
    const context = this.context;
    if (!context) return;
    try {
      if (this.state.phase === 'playing') {
        this.set({ ...this.state, phase: 'paused' });
        await context.suspend();
        this.log('Lecture mise en pause');
      } else if (this.state.phase === 'paused') {
        this.set({ ...this.state, phase: 'playing' });
        await context.resume();
        this.log('Lecture reprise');
      }
    } catch (error) {
      if (this.active) {
        this.stop();
        this.log('Erreur de reprise audio · ' + String(error));
        this.set({ phase: 'error', message: 'Impossible de reprendre la lecture audio.' });
        console.error(error);
      }
    }
  }

  async play(chunks: SpeechChunks, settings: SpeechSettings, target: string) {
    if (this.state.target === target) { this.log('Lecture arrêtée'); this.stop(); return; }
    this.stop();
    const { signal } = this.active = new AbortController();
    const iterator = (chunks as AsyncIterable<SpeechChunk>)[Symbol.asyncIterator]?.()
      ?? (chunks as Iterable<SpeechChunk>)[Symbol.iterator]();
    let stage = 'Ouverture de la sortie audio';
    this.log('Lecture demandée · ' + target + ' · ' + (settings.engine === 'reverb' ? 'Reverb' : 'KittenTTS ' + settings.model)
      + ' ' + settings.format.toUpperCase() + ' · ' + settings.voice);
    try {
      // Start/resume Web Audio inside the initiating click, before any await.
      const context = this.context ??= new AudioContext();
      const resumed = context.resume();
      this.set({ phase: 'loading', target, message: settings.engine === 'reverb'
        ? 'Préparation de Reverb… Le premier chargement peut prendre du temps.'
        : 'Préparation de la voix…' });
      await resumed;
      if (signal.aborted) return;
      this.log('Sortie audio prête · ' + context.state);
      stage = 'Préparation du premier morceau';
      const isReverb = settings.engine === 'reverb';
      let shortReverbSegments = false;
      const queue = prefetchSpeech(iterator, isReverb ? 1 : settings.workers, signal, async (chunk, slot, keepStart) => {
        this.log('Morceau préparé' + (chunk.marker ? ' · ' + chunk.marker : ''));
        const request = { kind: 'speak', settings, text: prepareSpeechInput(chunk.text), keepStart, joinWithoutPause: chunk.pauseBefore !== undefined } as const;
        try {
          return { chunk, samples: await this.request(slot, { ...request, shortReverbSegments }) };
        } catch (error) {
          if (!isReverb || signal.aborted || shortReverbSegments
            || !/device (?:is )?lost|context lost|périphérique webgpu perdu/i.test(String(error))) throw error;
          shortReverbSegments = true;
          this.log('Reprise de Reverb après perte du GPU · segments de 160 caractères au plus');
          this.resetWorker(slot, new Error('Périphérique WebGPU perdu'));
          return { chunk, samples: await this.request(slot, { ...request, shortReverbSegments }) };
        }
      }, isReverb ? { max: 6, refillAt: 2 } : undefined);
      type Part = Awaited<ReturnType<typeof queue.take>>;
      const recent: { chunk: SpeechChunk; buffer: AudioBuffer }[] = [];
      let pending: Promise<Part> | undefined;
      let cursor = 0;
      let seek: number | undefined;
      let interrupt: (() => void) | undefined;
      let lastEnd = 0;
      this.replay = (href, offset) => {
        const index = recent.findIndex(({ chunk: { position } }) => position?.href === href && offset >= position.start && offset < position.end);
        if (index < 0) return false;
        seek = index;
        if (this.state.phase === 'paused') void context.resume().catch(error => console.error(error));
        interrupt?.();
        return true;
      };
      while (!signal.aborted) {
        if (seek !== undefined) {
          cursor = seek;
          seek = undefined;
          lastEnd = 0;
          this.log('Relecture audio depuis le cache');
        }
        if (cursor === recent.length) {
          if (recent.length && !pending) {
            stage = 'Préparation du morceau suivant';
            if (!queue.ready) {
              this.log('Attente du prochain tampon audio');
              this.set({ phase: 'loading', target, message: 'Préparation de la suite…' });
            }
          }
          pending ??= queue.take();
          const interrupted = new Promise<undefined>(resolve => { interrupt = () => resolve(undefined); });
          const wake = () => interrupt?.();
          signal.addEventListener('abort', wake, { once: true });
          const next = await Promise.race([pending, interrupted]).finally(() => {
            signal.removeEventListener('abort', wake);
            interrupt = undefined;
          });
          if (signal.aborted) return;
          if (seek !== undefined) continue;
          pending = undefined;
          if (!next) break;
          const buffer = context.createBuffer(1, next.samples.length, SAMPLE_RATE);
          buffer.getChannelData(0).set(next.samples);
          recent.push({ chunk: next.chunk, buffer });
          if (recent.length > (next.chunk.position ? 3 : 1)) { recent.shift(); cursor--; }
        }
        stage = 'Lecture du tampon audio';
        const { chunk, buffer } = recent[cursor];
        const source = this.source = context.createBufferSource();
        source.buffer = buffer;
        const rate = settings.engine === 'reverb' ? Number((settings.speed + .2).toFixed(1)) : 1;
        source.playbackRate.value = rate;
        source.connect(context.destination);
        const start = chunk.pauseBefore === undefined
          ? Math.max(context.currentTime + .01, lastEnd + .12)
          : Math.max(context.currentTime, lastEnd ? lastEnd + chunk.pauseBefore : 0);
        let announcementTimer = 0;
        let announced = false;
        const announce = () => {
          announced = true;
          chunk.onStart?.();
          this.log('Lecture du morceau' + (chunk.marker ? ' · ' + chunk.marker : ''));
          this.set({ phase: 'playing', target, marker: chunk.marker });
        };
        const announceAtStart = () => {
          window.clearTimeout(announcementTimer);
          if (announced || context.state !== 'running') return;
          const remaining = start - context.currentTime;
          if (remaining > .01) announcementTimer = window.setTimeout(announceAtStart, Math.ceil(remaining * 1000));
          else announce();
        };
        const ended = new Promise<void>(resolve => {
          function finish() {
            signal.removeEventListener('abort', finish);
            context.removeEventListener('statechange', announceAtStart);
            window.clearTimeout(announcementTimer);
            source.onended = null;
            source.disconnect();
            resolve();
          }
          source.onended = () => { if (!announced) announce(); finish(); };
          interrupt = () => { source.stop(); finish(); };
          signal.addEventListener('abort', finish, { once: true });
        });
        source.start(start);
        lastEnd = start + buffer.duration / rate;
        if (chunk.pauseBefore === undefined) announce();
        else {
          context.addEventListener('statechange', announceAtStart);
          announceAtStart();
        }

        await ended;
        interrupt = undefined;
        if (signal.aborted) return;
        this.source = undefined;
        cursor++;
      }
      if (!signal.aborted) {
        this.stop();
        if (recent.length) this.log('Lecture terminée');
        else {
          this.log('Aucun morceau de texte disponible');
          this.set({ phase: 'error', message: 'Aucun texte à lire à cet endroit.' });
        }
      }
    } catch (error) {
      if (signal.aborted) return;
      this.stop();
      const message = error instanceof Error ? error.message : String(error);
      this.log(stage + ' · échec · ' + message);
      if (settings.engine === 'reverb') this.resetWorker(0, new Error(message));
      this.set({ phase: 'error', message: 'Lecture interrompue · ' + message });
      console.error(error);
    } finally {
      void Promise.resolve(iterator.return?.()).catch(() => {});
    }
  }
}
