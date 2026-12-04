import { speechAvailableOffline } from './cache';
import { SPEECH_MODELS, type SpeechFormat, type SpeechModel, type SpeechSettings } from './models';
import { SpeechPlayer, speechSupported, type SpeechChunks, type SpeechState } from './player';

const STORAGE_KEY = 'literae-speech-settings';
const SPEEDS = [.7, .8, .9, 1, 1.1, 1.2, 1.3, 1.4, 1.5];
const DEFAULT_SPEED = .8;

function readSettings(): SpeechSettings {
  let saved: Partial<SpeechSettings> | null = null;
  try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch {}
  const model = saved?.model && Object.hasOwn(SPEECH_MODELS, saved.model) ? saved.model : 'mini';
  const voices = SPEECH_MODELS[model].voices;
  return {
    model,
    voice: saved?.voice && Object.hasOwn(voices, saved.voice) ? saved.voice : Object.keys(voices)[0],
    format: saved?.format === 'int4' ? 'int4' : 'int8',
    workers: saved?.workers === 1 ? 1 : 2,
    wasmThreads: globalThis.crossOriginIsolated && (saved?.wasmThreads === 2 || saved?.wasmThreads === 4) ? saved.wasmThreads : 1,
    speed: typeof saved?.speed === 'number' && SPEEDS.includes(saved.speed) ? saved.speed : DEFAULT_SPEED,
  };
}

type Options = {
  onStart?: () => void;
  onEnabled?: (enabled: boolean) => void;
  onState?: (state: SpeechState) => void;
};

export function mountSpeechControls(root: HTMLElement, options: Options) {
  if (!speechSupported()) return { play: async () => {}, stop() {}, dispose() {} };
  const player = new SpeechPlayer(render);
  const play = (chunks: SpeechChunks, target: string) => player.play(chunks, { ...settings }, target);
  const controller = { play, stop: () => player.stop(), dispose: () => player.dispose() };

  root.hidden = false;
  root.innerHTML = `
    <details class="speech-settings">
      <summary aria-label="Lecture audio" title="Lecture audio"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4V5Zm4 4a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/></svg></summary>
      <div class="speech-panel">
        <div class="speech-fields">
          <label>Modèle <select data-speech="model"></select></label>
          <label>Format <select data-speech="format"><option value="int8">INT8</option><option value="int4">INT4</option></select></label>
          <label>Voix <select data-speech="voice"></select></label>
          <label>Vitesse <select data-speech="speed"></select></label>
          <label>Workers <select data-speech="workers"><option value="1">1</option><option value="2">2</option></select></label>
          <label>Threads WASM par worker <select data-speech="threads"><option value="1">1</option><option value="2">2</option><option value="4">4</option></select></label>
        </div>
        <p class="speech-status" data-speech="isolation" hidden>Plusieurs threads WASM nécessitent une page isolée (COOP/COEP).</p>
        <div class="speech-actions">
          <button type="button" data-speech="start"></button>
          <button type="button" data-speech="pause" hidden>Pause</button>
          <button type="button" data-speech="stop" hidden>Arrêter</button>
        </div>
        <button type="button" data-speech="download">Télécharger pour le mode hors ligne</button>
        <p class="speech-status" role="status" data-speech="status"></p>
      </div>
    </details>`;
  const find = <T extends HTMLElement>(name: string) => root.querySelector<T>('[data-speech=' + name + ']')!;
  const details = root.querySelector('details')!;
  const summary = details.querySelector('summary')!;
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
  const pause = find<HTMLButtonElement>('pause');
  const stop = find<HTMLButtonElement>('stop');
  const download = find<HTMLButtonElement>('download');
  const status = find<HTMLParagraphElement>('status');

  let settings = readSettings();
  let enabled = false;
  let phase: SpeechState['phase'] = 'idle';
  let downloading = false;
  let playbackText = '';
  let storageText = '';
  let revision = 0;
  const listeners = new AbortController();
  const { signal } = listeners;

  function refreshStatus() {
    status.textContent = [playbackText, storageText].filter(Boolean).join(' ');
  }

  function refreshControls() {
    const active = phase === 'loading' || phase === 'playing' || phase === 'paused';
    root.dataset.speechPhase = phase;
    summary.title = active ? 'Lecture audio en cours · commandes' : 'Lecture audio';
    summary.setAttribute('aria-label', summary.title);
    start.hidden = !!options.onStart && active;
    start.textContent = options.onStart ? 'Écouter depuis le texte affiché' : enabled ? 'Désactiver l’écoute' : 'Activer l’écoute';
    pause.hidden = phase !== 'playing' && phase !== 'paused';
    pause.textContent = phase === 'paused' ? 'Reprendre' : 'Pause';
    stop.hidden = !active;
  }

  function render(state: SpeechState) {
    phase = state.phase;
    if (state.phase === 'error') details.open = true;
    playbackText = state.message || (phase === 'playing' ? 'Lecture en cours.' : phase === 'paused' ? 'Lecture en pause.' : '');
    refreshControls();
    refreshStatus();
    options.onState?.(state);
  }

  function refreshSettings() {
    model.replaceChildren(...Object.entries(SPEECH_MODELS).map(([key, info]) =>
      new Option(info.label + ' · ' + info.size[settings.format] + ' Mo', key)));
    model.value = settings.model;
    format.value = settings.format;
    voice.replaceChildren(...Object.entries(SPEECH_MODELS[settings.model].voices).map(([key, label]) => new Option(label, key)));
    voice.value = settings.voice;
    speed.value = String(settings.speed);
    workers.value = String(settings.workers);
    threads.value = String(settings.wasmThreads);
    updateThreadAvailability();
  }

  async function refreshOffline() {
    const current = ++revision;
    const ready = await speechAvailableOffline(settings).catch(() => false);
    if (current !== revision || downloading) return;
    download.disabled = ready;
    download.textContent = ready ? 'Disponible hors ligne' : 'Télécharger pour le mode hors ligne';
  }

  for (const input of [model, format, voice, speed, workers, threads]) input.addEventListener('change', () => {
    if (settings.model !== model.value || settings.format !== format.value || settings.workers !== Number(workers.value) || settings.wasmThreads !== Number(threads.value)) player.dispose();
    else player.stop();
    settings = { model: model.value as SpeechModel, format: format.value as SpeechFormat, voice: voice.value, speed: Number(speed.value), workers: Number(workers.value) as SpeechSettings['workers'], wasmThreads: Number(threads.value) as SpeechSettings['wasmThreads'] };
    if (!Object.hasOwn(SPEECH_MODELS[settings.model].voices, settings.voice)) settings.voice = Object.keys(SPEECH_MODELS[settings.model].voices)[0];
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch {}
    storageText = '';
    refreshSettings();
    refreshStatus();
    void refreshOffline();
  }, { signal });

  start.addEventListener('click', () => {
    if (options.onStart) { options.onStart(); return; }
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
    for (const input of [model, format, voice, speed, workers, download]) input.disabled = true;
    updateThreadAvailability();
    storageText = 'Téléchargement du modèle et du moteur…';
    refreshStatus();
    try {
      await player.download(settings);
      storageText = '';
    } catch (error) {
      if (signal.aborted) return;
      storageText = 'Téléchargement impossible. Vérifiez la connexion et l’espace disponible.';
      console.error(error);
    } finally {
      downloading = false;
      for (const input of [model, format, voice, speed, workers, download]) input.disabled = false;
      updateThreadAvailability();
      refreshStatus();
      void refreshOffline();
    }
  }, { signal });
  details.addEventListener('toggle', () => { if (details.open) void refreshOffline(); }, { signal });
  document.addEventListener('pointerdown', event => { if (!root.contains(event.target as Node)) details.open = false; }, { signal });
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && details.open) { details.open = false; summary.focus(); event.preventDefault(); }
  }, { signal });

  speed.replaceChildren(...SPEEDS.map(value => new Option((value + .2).toFixed(1).replace('.', ',') + '×', String(value))));
  refreshSettings();
  refreshControls();
  return { ...controller, dispose() { listeners.abort(); player.dispose(); } };
}
