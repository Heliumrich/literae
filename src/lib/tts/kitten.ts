import type * as Ort from 'onnxruntime-web/wasm';
import { unzipSync } from 'fflate';
import { ttsRuntimeUrl } from './assets.mjs';
import { readSpeechAsset } from './cache';
import { modelUrls, SAMPLE_RATE, type KittenSettings } from './models';

const STYLE_WIDTH = 256;
const MAX_PHONEMES = 350;
const decoder = new TextDecoder();

type Espeak = {
  HEAPU8: Uint8Array;
  _free(pointer: number): void;
  eSpeakNGWorker: new () => {
    set_voice(voice: string): number;
    convert_to_phonemes(text: string, ipa: boolean): { ptr: number };
  };
};

function absoluteRuntimeUrl(name: string) {
  return new URL(ttsRuntimeUrl(name), self.location.origin).href;
}

async function loadPhonemizer() {
  const moduleUrl = absoluteRuntimeUrl('espeak-ng.js');
  const { default: createEspeak } = await import(/* @vite-ignore */ moduleUrl);
  const data = await (await readSpeechAsset(ttsRuntimeUrl('espeak-ng.data'))).arrayBuffer();
  const module: Espeak = await createEspeak({ getPreloadedPackage: () => data });
  const worker = new module.eSpeakNGWorker();
  if (worker.set_voice('fr') !== 0) throw new Error('Voix eSpeak française indisponible');
  return (text: string) => {
    const { ptr } = worker.convert_to_phonemes(text, true);
    if (!ptr) return '';
    const end = module.HEAPU8.indexOf(0, ptr);
    const phonemes = decoder.decode(module.HEAPU8.subarray(ptr, end));
    module._free(ptr);
    return phonemes;
  };
}

// Recover the punctuation stripped by eSpeak and use Kitten's IPA conventions.
function frenchPhonemes(text: string, phonemize: (text: string) => string) {
  const clauses = text.replaceAll('’', "'").replace(/[\u0000-\u001f]/gu, ' ')
    .split(/([,.!?;:…«»()[\]“”"]+)/u);
  return clauses.map((part, index) => {
    if (index % 2) return part.replaceAll('«', '“').replaceAll('»', '”').replace(/[\[\]]/gu, '');
    if (!part.trim()) return part;
    const ipa = phonemize(part.trim()).replace(/\([a-z-]+\)/gu, '')
      .replace(/\s*\|\s*/gu, ' ').replaceAll('d_z', 'ʣ').replaceAll('d_ʒ', 'ʤ')
      .replaceAll('t_s', 'ʦ').replaceAll('t_ʃ', 'ʧ').replace(/[_\-\u032a\u0329\u030d\u032f]/gu, '');
    return part.replace(part.trim(), () => ipa.trim());
  }).join('').trim().replace(/\s+/gu, ' ');
}

function styleRows(npy: Uint8Array | undefined) {
  // Kitten distributes NumPy v1 little-endian float32 [rows, 256] arrays.
  if (!npy || npy[0] !== 0x93 || decoder.decode(npy.subarray(1, 6)) !== 'NUMPY' || npy[6] !== 1) {
    throw new Error('Voix KittenTTS invalide');
  }
  const offset = 10 + new DataView(npy.buffer, npy.byteOffset).getUint16(8, true);
  const header = decoder.decode(npy.subarray(10, offset));
  const shape = header.match(/'shape':\s*\((\d+),\s*256\)/u);
  if (!shape || !header.includes("'<f4'") || !header.includes("'fortran_order': False")
    || npy.length !== offset + Number(shape[1]) * STYLE_WIDTH * 4) {
    throw new Error('Format de voix KittenTTS inconnu');
  }
  return new Float32Array(npy.slice(offset).buffer);
}

function* tokenBatches(ipa: string, vocab: Record<string, number>) {
  let start = 0;
  const symbols = Array.from(ipa);
  while (start < symbols.length) {
    let end = Math.min(start + MAX_PHONEMES, symbols.length);
    const space = symbols.lastIndexOf(' ', end);
    if (end < symbols.length && space > start) end = space;
    const ids = Array.from(symbols.slice(start, end).join('').trim()).flatMap(symbol => {
      const id = vocab['()'.includes(symbol) ? ',' : symbol];
      return id === undefined ? [] : [id];
    });
    if (ids.length) yield [0, ...ids, 10, 0];
    start = end;
  }
}

function trimAudio(waveform: Float32Array, durations: BigInt64Array, keepStart: boolean) {
  const frames = durations.reduce((sum, duration) => sum + Number(duration), 0);
  const samplesPerFrame = Math.max(1, Math.round(waveform.length / Math.max(frames, 1)));
  const lead = keepStart ? 0 : Math.max(0, Number(durations[0]) - 1) * samplesPerFrame;
  const trail = Math.max(0, Number(durations[durations.length - 1]) - 1) * samplesPerFrame;
  const samples = lead + trail + samplesPerFrame < waveform.length ? waveform.slice(lead, waveform.length - trail) : waveform.slice();
  for (let i = 0; i < samples.length; i++) samples[i] = Math.max(-1, Math.min(1, samples[i]));
  const fade = Math.min(120, Math.floor(samples.length / 8));
  for (let i = 0; i < fade; i++) {
    samples[i] *= i / fade;
    samples[samples.length - 1 - i] *= i / fade;
  }
  return samples;
}

let runtime: Promise<typeof Ort> | undefined;
let phonemizer: ReturnType<typeof loadPhonemizer> | undefined;

async function loadRuntime(threads: KittenSettings['wasmThreads']): Promise<typeof Ort> {
  const url = absoluteRuntimeUrl('ort.wasm.min.js');
  const ort: typeof Ort = await import(/* @vite-ignore */ url);
  ort.env.wasm.numThreads = self.crossOriginIsolated ? threads : 1;
  ort.env.wasm.wasmPaths = {
    mjs: absoluteRuntimeUrl('ort-wasm-simd-threaded.js'),
    wasm: absoluteRuntimeUrl('ort-wasm-simd-threaded.wasm'),
  };
  return ort;
}

export async function loadKitten(settings: KittenSettings) {
  const urls = modelUrls(settings);
  const [ort, phonemize, vocab, voices, weights] = await Promise.all([
    runtime ??= loadRuntime(settings.wasmThreads).catch(error => { runtime = undefined; throw error; }),
    phonemizer ??= loadPhonemizer().catch(error => { phonemizer = undefined; throw error; }),
    readSpeechAsset(urls.vocab, true).then(response => response.json() as Promise<Record<string, number>>),
    readSpeechAsset(urls.voices, true).then(response => response.arrayBuffer()).then(bytes => unzipSync(new Uint8Array(bytes))),
    readSpeechAsset(urls.weights, true).then(response => response.arrayBuffer()),
  ]);
  const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] });
  let voiceKey = '';
  let rows: Float32Array;
  return {
    release: () => session.release(),
    async speak(text: string, { voice, speed }: KittenSettings, keepStart: boolean, joinWithoutPause = false) {
      if (voiceKey !== voice) {
        rows = styleRows(voices[voice + '.npy']);
        voiceKey = voice;
      }
      const audio: Float32Array[] = [];
      for (const tokens of tokenBatches(frenchPhonemes(text, phonemize), vocab)) {
        const row = Math.min(tokens.length - 1, rows.length / STYLE_WIDTH - 1) * STYLE_WIDTH;
        const input = {
          input_ids: new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]),
          style: new ort.Tensor('float32', rows.subarray(row, row + STYLE_WIDTH), [1, STYLE_WIDTH]),
          speed: new ort.Tensor('float32', Float32Array.of(speed), [1]),
        };
        let output: Awaited<ReturnType<typeof session.run>> | undefined;
        try {
          output = await session.run(input);
          const samples = trimAudio(output.waveform.data as Float32Array, output.durations.data as BigInt64Array, keepStart);
          if (audio.length && !joinWithoutPause) audio.push(new Float32Array(.15 * SAMPLE_RATE));
          audio.push(samples);
          keepStart = false;
        } finally {
          Object.values(input).forEach(tensor => tensor.dispose());
          if (output) Object.values(output).forEach(tensor => tensor.dispose());
        }
      }
      const samples = new Float32Array(audio.reduce((sum, part) => sum + part.length, 0));
      let offset = 0;
      for (const part of audio) { samples.set(part, offset); offset += part.length; }
      if (!samples.length || samples.some(sample => !Number.isFinite(sample))) throw new Error('Audio KittenTTS invalide');
      return samples;
    },
  };
}
