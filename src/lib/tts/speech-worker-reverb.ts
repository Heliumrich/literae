import tgpu from 'typegpu';
import { initRunntime } from 'runntime/core';
import { createTextToSpeech, type TextToSpeech, type Voice } from 'runntime/zoo';
import { Verbalizer } from 'verbalis/core';
import { language } from 'verbalis/fr';
import { readSpeechAsset, readSpeechBlob } from './cache';
import { REVERB_CODEC, REVERB_TOKENIZER, reverbVoice, reverbWeights, SAMPLE_RATE, type ReverbSettings } from './models';
import { splitSpeech } from './text';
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

async function load(settings: ReverbSettings) {
  if (!device) {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('WebGPU indisponible dans le worker');
    const gpu = await adapter.requestDevice({
      requiredFeatures: (['shader-f16', 'subgroups'] as const).filter(feature => adapter.features.has(feature)),
      requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize },
    });
    initRunntime(tgpu.initFromDevice({ device: gpu }));
    device = gpu;
    void gpu.lost.then(() => {
      if (device !== gpu) return;
      device = undefined;
      current?.tts.dispose();
      current = undefined;
    });
  }
  const [modelPath, codecPath, tokenizer] = await Promise.all([
    weights(reverbWeights(settings.format)),
    weights(REVERB_CODEC),
    readSpeechAsset(REVERB_TOKENIZER, true).then(response => response.blob()),
  ]);
  const tokenizerPath = URL.createObjectURL(tokenizer);
  try {
    return await createTextToSpeech({ modelPath, codecPath, tokenizerPath });
  } finally {
    URL.revokeObjectURL(tokenizerPath);
  }
}

async function loadVoice(key: ReverbSettings['voice']) {
  const saved = voices.get(key);
  if (saved) return saved;
  const json = await (await readSpeechAsset(reverbVoice(key), true)).json();
  const voice: Voice = {
    codes: Int32Array.from(json.codes), frames: json.frames, transcript: verbalizer.process(json.transcript),
    language: 'fr', speechFrames: json.speech_frames,
  };
  voices.set(key, voice);
  return voice;
}

// Limit the size of GPU allocations even when an entire verse has no sentence break.
const REVERB_CHARS = 85;
const GAP_SAMPLES = Math.round(SAMPLE_RATE * .12);

async function synthesize(tts: TextToSpeech, gpu: GPUDevice, text: string, voice: Voice) {
  const clips: Float32Array[] = [];
  for (const part of splitSpeech(verbalizer.process(text), true, REVERB_CHARS)) {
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
    if (!clip.length || clip.some(sample => !Number.isFinite(sample)) || !clip.some(sample => Math.abs(sample) > 1e-5)) {
      throw new Error('Audio Reverb vide ou invalide');
    }
    clips.push(clip);
  }
  if (!clips.length) throw new Error('Aucun texte à synthétiser');
  if (clips.length === 1) return clips[0];
  const joined = new Float32Array(clips.reduce((size, clip) => size + clip.length, (clips.length - 1) * GAP_SAMPLES));
  let offset = 0;
  for (const clip of clips) {
    joined.set(clip, offset);
    offset += clip.length + GAP_SAMPLES;
  }
  return joined;
}

worker.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  let stage = 'Chargement de Reverb';
  try {
    const { settings } = data;
    if (settings.engine !== 'reverb') throw new Error('Moteur Reverb attendu');
    if (current?.format !== settings.format) {
      current?.tts.dispose();
      current = undefined;
      const tts = await load(settings);
      if (tts.sampleRate !== SAMPLE_RATE) { tts.dispose(); throw new Error('Fréquence Reverb inattendue'); }
      if (!device) { tts.dispose(); throw new Error('Périphérique WebGPU perdu'); }
      current = { format: settings.format, tts };
    }
    stage = 'Chargement de la voix Reverb';
    const voice = await loadVoice(settings.voice);
    stage = 'Synthèse Reverb';
    if (!device || !current) throw new Error('Périphérique WebGPU perdu');
    const samples = await synthesize(current.tts, device, data.text, voice);
    worker.postMessage({ id: data.id, samples } satisfies WorkerReply, [samples.buffer]);
  } catch (error) {
    worker.postMessage({
      id: data.id,
      error: stage + ' · ' + (error instanceof Error ? error.message : String(error)),
    } satisfies WorkerReply);
  }
};
