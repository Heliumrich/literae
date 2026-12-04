import tgpu from 'typegpu';
import { initRunntime } from 'runntime/core';
import { createTextToSpeech, type TextToSpeech, type Voice } from 'runntime/zoo';
import { Verbalizer } from 'verbalis/core';
import { language } from 'verbalis/fr';
import { readSpeechAsset, readSpeechBlob } from './cache';
import { REVERB_CODEC, REVERB_TOKENIZER, reverbVoice, reverbWeights, SAMPLE_RATE, type ReverbSettings } from './models';
import { splitReverbSpeech, splitSpeech } from './text';
import type { WorkerReply, WorkerRequest } from './speech.worker';

const worker = self as unknown as DedicatedWorkerGlobalScope;
const verbalizer = new Verbalizer(language());
let device: GPUDevice | undefined;
let current: { format: ReverbSettings['format']; tts: TextToSpeech } | undefined;
const voices = new Map<ReverbSettings['voice'], Voice>();

async function weights(url: string) {
  const file = await readSpeechBlob(url);
  return {
    async read(begin: number, end: number) {
      if (begin < 0 || end > file.size || end < begin) throw new Error('Poids Reverb incomplets');
      return new Uint8Array(await file.slice(begin, end).arrayBuffer());
    },
  };
}

async function load(settings: ReverbSettings, step: (label: string) => void, log: (message: string) => void) {
  if (!device) {
    step('Détection de l’adaptateur WebGPU');
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('WebGPU indisponible dans le worker');
    const requiredFeatures = (['shader-f16', 'subgroups'] as const).filter(feature => adapter.features.has(feature));
    log('WebGPU · ' + (adapter.info?.description || adapter.info?.vendor || 'adaptateur détecté')
      + ' · tampon maximal ' + Math.round(adapter.limits.maxBufferSize / 1048576) + ' Mio'
      + ' · fonctions GPU ' + (requiredFeatures.join(', ') || 'standard'));
    step('Ouverture du périphérique WebGPU');
    const gpu = await adapter.requestDevice({
      requiredFeatures,
      requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize },
    });
    initRunntime(tgpu.initFromDevice({ device: gpu }));
    device = gpu;
    void gpu.lost.then(info => {
      if (device !== gpu) return;
      log('Périphérique WebGPU perdu · ' + info.reason + (info.message ? ' · ' + info.message : ''));
      device = undefined;
      current?.tts.dispose();
      current = undefined;
    });
  }
  step('Chargement des fichiers Reverb');
  const [modelPath, codecPath, tokenizer] = await Promise.all([
    weights(reverbWeights(settings.format)),
    weights(REVERB_CODEC),
    readSpeechAsset(REVERB_TOKENIZER, true).then(response => response.blob()),
  ]);
  const tokenizerPath = URL.createObjectURL(tokenizer);
  try {
    step('Initialisation du modèle sur le GPU');
    let progress = -1;
    const tts = await createTextToSpeech({ modelPath, codecPath, tokenizerPath }, {
      onProgress: (_, done, total) => {
        if (!total) return;
        const milestone = Math.min(4, Math.floor(done * 4 / total));
        if (milestone > progress) {
          progress = milestone;
          log('Chargement des poids sur le GPU · ' + (milestone * 25) + ' %');
        }
      },
    });
    log('Modèle Reverb prêt');
    return tts;
  } finally {
    URL.revokeObjectURL(tokenizerPath);
  }
}

async function loadVoice(key: ReverbSettings['voice'], step: (label: string) => void) {
  const saved = voices.get(key);
  if (saved) return saved;
  step('Chargement du fichier de voix Reverb');
  const json = await (await readSpeechAsset(reverbVoice(key), true)).json();
  step('Normalisation du texte de référence de la voix');
  const voice: Voice = {
    codes: Int32Array.from(json.codes), frames: json.frames, transcript: verbalizer.process(json.transcript),
    language: 'fr', speechFrames: json.speech_frames,
  };
  voices.set(key, voice);
  return voice;
}

async function synthesize(tts: TextToSpeech, gpu: GPUDevice, parts: string[], voice: Voice, gapSamples: number, step: (label: string) => void) {
  const clips: Float32Array[] = [];
  for (const [index, part] of parts.entries()) {
    step('Synthèse Reverb · segment ' + (index + 1) + '/' + parts.length + ' · ' + part.length + ' caractères');
    gpu.pushErrorScope('out-of-memory');
    gpu.pushErrorScope('internal');
    gpu.pushErrorScope('validation');
    let clip: Float32Array;
    try {
      clip = await tts.synthesize(part, voice);
    } finally {
      const errors = await Promise.all([gpu.popErrorScope(), gpu.popErrorScope(), gpu.popErrorScope()]);
      const error = errors.find(Boolean);
      if (error) throw new Error(error.message);
    }
    step('Validation du tampon audio · segment ' + (index + 1) + '/' + parts.length);
    if (!clip.length || clip.some(sample => !Number.isFinite(sample)) || !clip.some(sample => Math.abs(sample) > 1e-5)) {
      throw new Error('Audio Reverb vide ou invalide');
    }
    clips.push(clip);
  }
  if (clips.length === 1) return clips[0];
  step('Assemblage des segments audio');
  const joined = new Float32Array(clips.reduce((size, clip) => size + clip.length, (clips.length - 1) * gapSamples));
  let offset = 0;
  for (const clip of clips) {
    joined.set(clip, offset);
    offset += clip.length + gapSamples;
  }
  return joined;
}

worker.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  let stage = 'Préparation du texte';
  const log = (message: string) => worker.postMessage({ id: data.id, log: '#' + data.id + ' · ' + message } satisfies WorkerReply);
  const step = (label: string) => {
    stage = label;
    log(label);
  };
  try {
    const { settings } = data;
    if (settings.engine !== 'reverb') throw new Error('Moteur Reverb attendu');
    step('Normalisation du texte français · ' + data.text.length + ' caractères');
    const spoken = verbalizer.process(data.text);
    step('Découpage du texte normalisé · ' + spoken.length + ' caractères');
    const parts = [...(data.shortReverbSegments ? splitSpeech(spoken, true, 160) : splitReverbSpeech(spoken))];
    if (!parts.length) throw new Error('Aucun texte à synthétiser');
    log('Texte prêt · ' + parts.length + ' segment(s)' + (data.shortReverbSegments ? ' · plafond 160 caractères' : ''));
    if (current?.format !== settings.format) {
      current?.tts.dispose();
      current = undefined;
      const tts = await load(settings, step, log);
      if (tts.sampleRate !== SAMPLE_RATE) { tts.dispose(); throw new Error('Fréquence Reverb inattendue'); }
      if (!device) { tts.dispose(); throw new Error('Périphérique WebGPU perdu'); }
      current = { format: settings.format, tts };
    }
    step('Préparation de la voix Reverb');
    const voice = await loadVoice(settings.voice, step);
    step('Préparation de la synthèse Reverb');
    if (!device || !current) throw new Error('Périphérique WebGPU perdu');
    const gapSamples = data.joinWithoutPause ? 0 : Math.round(SAMPLE_RATE * .12);
    const samples = await synthesize(current.tts, device, parts, voice, gapSamples, step);
    worker.postMessage({ id: data.id, samples } satisfies WorkerReply, [samples.buffer]);
  } catch (error) {
    worker.postMessage({
      id: data.id,
      error: stage + ' · ' + (error instanceof Error ? error.message : String(error)),
    } satisfies WorkerReply);
  }
};
