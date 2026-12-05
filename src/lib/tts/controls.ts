import { speechAvailableOffline } from './cache';
import { REVERB_VOICES, SPEECH_MODELS, type KittenSettings, type ReverbSettings, type SpeechFormat, type SpeechModel } from './models';
import { SpeechPlayer, speechSupported, type SpeechChunks, type SpeechState } from './player';

const STORAGE_KEY = 'literae-speech-settings';
const SPEEDS = [.7, .8, .9, 1, 1.1, 1.2, 1.3, 1.4, 1.5];
const DEFAULT_SPEED = .8;

type Engine = 'kitten' | 'reverb';

function readPreferences() {
  type Saved = Partial<Omit<KittenSettings, 'engine'>> & {
    engine?: Engine;
    reverb?: Partial<ReverbSettings>;
  };
  let saved: Saved | null = null;
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch {}
  const model = saved?.model && Object.hasOwn(SPEECH_MODELS, saved.model) ? saved.model : 'mini';
  const voices = SPEECH_MODELS[model].voices;
  const kitten: KittenSettings = {
    engine: 'kitten',
    model,
    voice: saved?.voice && Object.hasOwn(voices, saved.voice) ? saved.voice : Object.keys(voices)[0],
    format: saved?.format === 'int4' ? 'int4' : 'int8',
    workers: saved?.workers === 1 ? 1 : 2,
    wasmThreads: saved?.wasmThreads === 2 || saved?.wasmThreads === 4 ? saved.wasmThreads : 1,
    speed: validSpeed(saved?.speed),
  };
  const reverb: ReverbSettings = {
    engine: 'reverb',
    voice: saved?.reverb?.voice === 'fr_female_standard' ? 'fr_female_standard' : 'fr_male_standard',
    format: saved?.reverb?.format === 'int8' ? 'int8' : 'int4',
  };
  const choice = saved?.engine === 'kitten' || saved?.engine === 'reverb' ? saved.engine : undefined;
  return { kitten, reverb, choice };
}

function validSpeed(speed?: number) {
  return speed !== undefined && SPEEDS.includes(speed) ? speed : DEFAULT_SPEED;
}

type Options = {
  onStart?: (resume: boolean) => void;
  onReset?: () => void;
  onEnabled?: (enabled: boolean) => void;
  onState?: (state: SpeechState) => void;
};

export function mountSpeechControls(root: HTMLElement, options: Options) {
  if (!speechSupported()) return { engine: 'kitten' as const, play: async () => {}, stop() {}, dispose() {}, replayRecent: (_href: string, _offset: number) => false, setResumeAvailable(_available: boolean) {}, setSelectionMode(_enabled: boolean) {} };
  const player = new SpeechPlayer(render, log);
  const play = (chunks: SpeechChunks, target: string) => player.play(chunks, { ...preferences[engine] }, target);
  const controller = { play, stop: () => player.stop(), dispose: () => player.dispose() };

  root.hidden = false;
  root.innerHTML = `
    <details class="speech-settings">
      <summary aria-label="Lecture audio" title="Lecture audio"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Zm4 4a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/></svg></summary>
      <div class="speech-panel">
        <button type="button" class="speech-close" data-speech="close" aria-label="Fermer les réglages audio">×</button>
        <label class="speech-engine">Mode <select data-speech="engine">
          <option value="kitten">Rapide · KittenTTS</option>
          <option value="reverb" disabled>Qualité · Reverb</option>
        </select></label>
        <div class="speech-fields">
          <label data-speech="kitten-model">Modèle <select data-speech="model"></select></label>
          <label>Format <select data-speech="format"><option value="int8">INT8</option><option value="int4">INT4</option></select></label>
          <label>Voix <select data-speech="voice"></select></label>
          <label data-speech="kitten-speed">Vitesse <select data-speech="speed"></select></label>
        </div>
        <p class="speech-status" data-speech="gpu" hidden></p>
        <details class="speech-advanced" data-speech="advanced">
          <summary>Réglages avancés</summary>
          <div class="speech-fields">
            <label>Workers <select data-speech="workers"><option value="1">1</option><option value="2">2</option></select></label>
            <label>Threads WASM par worker <select data-speech="threads"><option value="1">1</option><option value="2">2</option><option value="4">4</option></select></label>
          </div>
          <p class="speech-status" data-speech="isolation" hidden>Plusieurs threads WASM nécessitent une page isolée (COOP/COEP).</p>
        </details>
        <p class="speech-status" data-speech="reverb-size" hidden></p>
        <div class="speech-actions">
          ${options.onStart ? '<button type="button" data-speech="continue" hidden>Continuer l’écoute</button>' : ''}
          <button type="button" data-speech="start"></button>
          <button type="button" data-speech="pause" hidden>Pause</button>
          <button type="button" data-speech="stop" hidden>Arrêter</button>
          ${options.onReset ? '<button type="button" data-speech="reset" hidden>Réinitialiser l’avancée audio</button>' : ''}
        </div>
        <button type="button" data-speech="download">Télécharger pour le mode hors ligne</button>
        <p class="speech-status" role="status" data-speech="status"></p>
        <details class="speech-diagnostic" data-speech="diagnostic" hidden>
          <summary>Journal audio</summary>
          <textarea data-speech="journal" readonly rows="7" aria-label="Journal de diagnostic audio"></textarea>
          <button type="button" data-speech="copy">Copier le journal</button>
          <p class="speech-status" data-speech="copy-status" role="status"></p>
        </details>
        <details class="speech-credits" data-speech="credits" hidden>
          <summary>Licence</summary>
          <p>
            <a href="https://huggingface.co/software-mansion/Reverb-TTS">Reverb-TTS de Software Mansion AI Labs</a> · <a href="https://creativecommons.org/licenses/by-nc/4.0/">CC BY-NC 4.0</a>.<br>
            Built with Higgs Materials licensed from Boson AI USA, Inc., Copyright Boson AI USA, Inc., All Rights Reserved and Meta Llama 3 licensed under the Meta Llama 3 Community License, Copyright Meta Platforms, Inc., All Right Reserved. Based on Meta Llama 3.
            <a href="/licenses/boson-higgs-audio-2.txt">Licence Boson</a> · <a href="/licenses/meta-llama-3.txt">Licence Meta</a>
          </p>
        </details>
      </div>
    </details>`;
  const find = <T extends HTMLElement>(name: string) => root.querySelector<T>('[data-speech=' + name + ']')!;
  const details = root.querySelector('details')!;
  const summary = details.querySelector('summary')!;
  const mode = find<HTMLSelectElement>('engine');
  const quality = mode.options[1];
  const model = find<HTMLSelectElement>('model');
  const format = find<HTMLSelectElement>('format');
  const voice = find<HTMLSelectElement>('voice');
  const speed = find<HTMLSelectElement>('speed');
  const workers = find<HTMLSelectElement>('workers');
  const threads = find<HTMLSelectElement>('threads');
  function updateThreadAvailability() {
    threads.disabled = downloading || !globalThis.crossOriginIsolated;
    find('isolation').hidden = globalThis.crossOriginIsolated;
  }
  const start = find<HTMLButtonElement>('start');
  const resume = root.querySelector<HTMLButtonElement>('[data-speech="continue"]');
  const reset = root.querySelector<HTMLButtonElement>('[data-speech="reset"]');
  const pause = find<HTMLButtonElement>('pause');
  const stop = find<HTMLButtonElement>('stop');
  const download = find<HTMLButtonElement>('download');
  const status = find<HTMLParagraphElement>('status');
  const diagnostic = find<HTMLDetailsElement>('diagnostic');
  const journal = find<HTMLTextAreaElement>('journal');
  const copyStatus = find('copy-status');
  const entries: string[] = [];

  const preferences = readPreferences();
  let engine: Engine = 'kitten';
  let gpuCheck: Promise<void> | undefined;
  let enabled = false;
  let selectionMode = false;
  let resumeAvailable = false;
  let phase: SpeechState['phase'] = 'idle';
  let downloading = false;
  let playbackText = '';
  let storageText = '';
  let revision = 0;
  const listeners = new AbortController();
  const { signal } = listeners;

  function log(message: string) {
    const line = '[' + (performance.now() / 1000).toFixed(2) + ' s] ' + message;
    entries.push(line);
    if (entries.length > 200) entries.shift();
    diagnostic.hidden = false;
    journal.value = entries.join('\n');
    journal.scrollTop = journal.scrollHeight;
    console.debug('[Literae audio]', line);
  }

  find('copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(journal.value);
      copyStatus.textContent = 'Journal copié.';
    } catch {
      journal.focus();
      journal.select();
      copyStatus.textContent = 'Journal sélectionné. Copiez-le depuis le navigateur.';
    }
  }, { signal });

  function refreshStatus() {
    status.textContent = [playbackText, storageText].filter(Boolean).join(' ');
  }

  function refreshControls() {
    const active = phase === 'loading' || phase === 'playing' || phase === 'paused';
    root.dataset.speechPhase = phase;
    summary.title = active ? 'Lecture audio en cours · commandes' : 'Lecture audio';
    summary.setAttribute('aria-label', summary.title);
    start.hidden = !!options.onStart && active;
    start.textContent = options.onStart
      ? selectionMode ? 'Désactiver l’écoute' : 'Écouter en choisissant un paragraphe'
      : enabled ? 'Désactiver l’écoute' : 'Activer l’écoute';
    if (resume) resume.hidden = active || !resumeAvailable;
    if (reset) reset.hidden = !resumeAvailable;
    pause.hidden = phase !== 'playing' && phase !== 'paused';
    pause.textContent = phase === 'paused' ? 'Reprendre' : 'Pause';
    stop.hidden = !active;
  }

  function render(state: SpeechState) {
    phase = state.phase;
    if (state.phase === 'error') {
      details.open = true;
      diagnostic.open = true;
    }
    playbackText = state.message || (phase === 'playing' ? 'Lecture en cours.' : phase === 'paused' ? 'Lecture en pause.' : '');
    refreshControls();
    refreshStatus();
    options.onState?.(state);
  }

  function refreshSettings() {
    const settings = preferences[engine];
    mode.value = engine;
    const isKitten = settings.engine === 'kitten';
    find('kitten-model').hidden = !isKitten;
    find('kitten-speed').hidden = !isKitten;
    find('advanced').hidden = !isKitten;
    find('credits').hidden = isKitten;
    const reverbSize = find('reverb-size');
    reverbSize.hidden = isKitten;
    reverbSize.textContent = isKitten ? '' : 'Premier téléchargement · environ ' + (settings.format === 'int4' ? '386' : '502') + ' Mo.';
    if (isKitten) {
      model.replaceChildren(...Object.entries(SPEECH_MODELS).map(([key, info]) =>
        new Option(info.label + ' · ' + info.size[settings.format] + ' Mo', key)));
      model.value = settings.model;
      workers.value = String(settings.workers);
      threads.value = String(globalThis.crossOriginIsolated ? settings.wasmThreads : 1);
      speed.value = String(settings.speed);
    }
    format.value = settings.format;
    const voices = isKitten ? SPEECH_MODELS[settings.model].voices : REVERB_VOICES;
    voice.replaceChildren(...Object.entries(voices).map(([key, label]) => new Option(label, key)));
    voice.value = settings.voice;
    updateThreadAvailability();
  }

  async function refreshOffline() {
    const current = ++revision;
    const ready = await speechAvailableOffline(preferences[engine]).catch(() => false);
    if (current !== revision || downloading) return;
    download.disabled = ready;
    download.textContent = ready ? 'Disponible hors ligne' : 'Télécharger pour le mode hors ligne';
  }

  async function detectGpu() {
    const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
    if (signal.aborted) return;
    quality.disabled = !adapter;
    if (!adapter) {
      const message = find('gpu');
      message.textContent = 'Le mode Qualité nécessite WebGPU.';
      message.hidden = false;
      return;
    }
    const readyOffline = navigator.onLine || await speechAvailableOffline(preferences.reverb).catch(() => false);
    if (signal.aborted || downloading || phase !== 'idle' || enabled) return;
    const shouldSelect = preferences.choice === 'reverb' || (!preferences.choice && !adapter.info?.isFallbackAdapter);
    if (shouldSelect && readyOffline) {
      engine = 'reverb';
      refreshSettings();
      void refreshOffline();
    }
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...preferences.kitten, engine: preferences.choice, reverb: preferences.reverb }));
    } catch {}
    storageText = '';
    refreshSettings();
    refreshStatus();
    void refreshOffline();
  }

  mode.addEventListener('change', () => {
    player.dispose();
    engine = mode.value === 'reverb' && !quality.disabled ? 'reverb' : 'kitten';
    preferences.choice = engine;
    save();
  }, { signal });

  for (const input of [model, format, voice, speed, workers, threads]) input.addEventListener('change', () => {
    const settings = preferences[engine];
    if (input === model || input === format || input === workers || input === threads) player.dispose();
    else player.stop();
    settings.format = format.value as SpeechFormat;
    if (settings.engine === 'kitten') {
      settings.speed = Number(speed.value);
      settings.model = model.value as SpeechModel;
      const voices = SPEECH_MODELS[settings.model].voices;
      settings.voice = Object.hasOwn(voices, voice.value) ? voice.value : Object.keys(voices)[0];
      settings.workers = workers.value === '1' ? 1 : 2;
      if (globalThis.crossOriginIsolated) settings.wasmThreads = Number(threads.value) as KittenSettings['wasmThreads'];
    } else {
      settings.voice = voice.value as ReverbSettings['voice'];
    }
    save();
  }, { signal });

  function startReader(resuming: boolean) {
    details.open = false;
    summary.focus({ preventScroll: true });
    options.onStart?.(resuming);
  }
  resume?.addEventListener('click', () => startReader(true), { signal });
  reset?.addEventListener('click', () => options.onReset?.(), { signal });
  start.addEventListener('click', () => {
    if (options.onStart) { startReader(false); return; }
    enabled = !enabled;
    root.dataset.speechEnabled = String(enabled);
    if (!enabled) player.stop();
    options.onEnabled?.(enabled);
    refreshControls();
    playbackText = enabled ? 'Cliquez sur un verset ou sur « Écouter le passage » dans une colonne.' : '';
    refreshStatus();
    if (enabled) { details.open = false; summary.focus(); }
  }, { signal });

  pause.addEventListener('click', () => { void player.togglePause(); }, { signal });
  stop.addEventListener('click', () => player.stop(), { signal });
  download.addEventListener('click', async () => {
    downloading = true;
    for (const input of [mode, model, format, voice, speed, workers, download]) input.disabled = true;
    updateThreadAvailability();
    storageText = 'Téléchargement du modèle et du moteur…';
    refreshStatus();
    try {
      await player.download(preferences[engine]);
      storageText = '';
    } catch (error) {
      if (signal.aborted) return;
      storageText = 'Téléchargement impossible. Vérifiez la connexion et l’espace disponible.';
      console.error(error);
    } finally {
      downloading = false;
      for (const input of [mode, model, format, voice, speed, workers, download]) input.disabled = false;
      updateThreadAvailability();
      refreshStatus();
      void refreshOffline();
    }
  }, { signal });
  details.addEventListener('toggle', () => {
    if (!details.open) return;
    gpuCheck ??= detectGpu();
    void refreshOffline();
  }, { signal });
  find('close').addEventListener('click', () => { details.open = false; summary.focus({ preventScroll: true }); }, { signal });
  document.addEventListener('click', event => { if (!event.composedPath().includes(root)) details.open = false; }, { signal });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && details.open) { details.open = false; summary.focus(); event.preventDefault(); }
  }, { signal });

  speed.replaceChildren(...SPEEDS.map(value => new Option((value + .2).toFixed(1).replace('.', ',') + '×', String(value))));
  refreshSettings();
  refreshControls();
  return {
    ...controller,
    replayRecent: (href: string, offset: number) => player.replayRecent(href, offset),
    get engine() { return engine; },
    setResumeAvailable(available: boolean) { resumeAvailable = available; refreshControls(); },
    setSelectionMode(value: boolean) {
      selectionMode = value;
      root.dataset.speechEnabled = String(value);
      refreshControls();
    },
    dispose() { listeners.abort(); player.dispose(); },
  };
}
