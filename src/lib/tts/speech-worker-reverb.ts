import tgpu from 'typegpu';
import { initRunntime } from 'runntime/core';
import { createTextToSpeech, type TextToSpeech, type Voice } from 'runntime/zoo';
import { Verbalizer } from 'verbalis/core';
import { language } from 'verbalis/fr';
import { readSpeechAsset, readSpeechBlob } from './cache';
import { REVERB_CODEC, REVERB_TOKENIZER, reverbVoice, reverbWeights, SAMPLE_RATE, type ReverbSettings } from './models';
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
    device = await adapter.requestDevice({
      requiredFeatures: adapter.features.has('shader-f16') ? ['shader-f16'] : [],
      requiredLimits: { maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize, maxBufferSize: adapter.limits.maxBufferSize },
    });
    initRunntime(tgpu.initFromDevice({ device }));
    void device.lost.then(() => { current?.tts.dispose(); current = undefined; device = undefined; });
  }
  const [modelPath, codecPath, tokenizer] = await Promise.all([
    weights(reverbWeights(settings.format)),
    weights(REVERB_CODEC),
    readSpeechAsset(REVERB_TOKENIZER, true).then(response => response.blob()),
  ]);
  const tokenizerPath = URL.createObjectURL(tokenizer);
  try {
    return await createTextToSpeech({ modelPath, codecPath, tokenizerPath, verbalize: text => verbalizer.process(text) });
  } finally {
    URL.revokeObjectURL(tokenizerPath);
  }
}

async function loadVoice(key: ReverbSettings['voice']) {
  const saved = voices.get(key);
  if (saved) return saved;
  const json = await (await readSpeechAsset(reverbVoice(key), true)).json();
  const voice: Voice = {
    codes: Int32Array.from(json.codes), frames: json.frames, transcript: json.transcript,
    language: 'fr', speechFrames: json.speech_frames,
  };
  voices.set(key, voice);
  return voice;
}

worker.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    const { settings } = data;
    if (settings.engine !== 'reverb') throw new Error('Moteur Reverb attendu');
    if (current?.format !== settings.format) {
      current?.tts.dispose();
      current = undefined;
      const tts = await load(settings);
      if (tts.sampleRate !== SAMPLE_RATE) { tts.dispose(); throw new Error('Fréquence Reverb inattendue'); }
      current = { format: settings.format, tts };
    }
    const samples = await current.tts.synthesize(data.text, await loadVoice(settings.voice));
    if (!samples.length || samples.some(sample => !Number.isFinite(sample))) throw new Error('Audio Reverb invalide');
    worker.postMessage({ id: data.id, samples } satisfies WorkerReply, [samples.buffer]);
  } catch (error) {
    worker.postMessage({ id: data.id, error: String(error) } satisfies WorkerReply);
  }
};
