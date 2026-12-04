import { TTS_RUNTIME_FILES, ttsRuntimeUrl } from './assets.mjs';

export const SPEECH_MODELS = {
  mini: {
    label: 'Mini', size: { int8: '83', int4: '48' },
    revision: '8e89ae2a718ee4bb893c67d67657e520e6112faf',
    voices: { julien: 'Julien', louis: 'Louis', mathis: 'Mathis', etienne: 'Étienne', antoine: 'Antoine', camille: 'Camille', chloe: 'Chloé', manon: 'Manon' },
  },
  nano: {
    label: 'Nano', size: { int8: '17', int4: '9' },
    revision: '0843ae614780b04e4260c91b601e374c4b81250d',
    voices: { gabriel: 'Gabriel', nicolas: 'Nicolas', juliette: 'Juliette' },
  },
  pico: {
    label: 'Pico', size: { int8: '8', int4: '4' },
    revision: 'a5632deac7d92f6178db814d933eba746a97f2dc',
    voices: { theo: 'Théo', baptiste: 'Baptiste', amelie: 'Amélie', lea: 'Léa' },
  },
} as const;

export const SAMPLE_RATE = 24000;
export type SpeechModel = keyof typeof SPEECH_MODELS;
export type SpeechFormat = 'int8' | 'int4';
export type KittenSettings = { engine: 'kitten'; model: SpeechModel; voice: string; format: SpeechFormat; speed: number; workers: 1 | 2; wasmThreads: 1 | 2 | 4 };

export const REVERB_VOICES = {
  fr_male_standard: 'Voix française masculine',
  fr_female_standard: 'Voix française féminine',
} as const;
export type ReverbSettings = { engine: 'reverb'; voice: keyof typeof REVERB_VOICES; format: SpeechFormat; speed: number };
export type SpeechSettings = KittenSettings | ReverbSettings;

const REVERB_BASE = 'https://huggingface.co/software-mansion/Reverb-TTS/resolve/9e9eb5673cded5a27d7731cbe52c7c9ff568e2b2/';
export const REVERB_CODEC = 'https://huggingface.co/software-mansion/higgs-audio-v2-tokenizer-Reverb/resolve/e0d9ccd2935d7f953764a83b09444dc0677a44a0/combined/safetensors/d8e8/model.safetensors';
export const REVERB_TOKENIZER = REVERB_BASE + 'model/tokenizer.json';
export const reverbWeights = (format: SpeechFormat) => REVERB_BASE + 'model/runntime/' + format + '/model.safetensors';
export const reverbVoice = (voice: ReverbSettings['voice']) => REVERB_BASE + 'voices/' + voice + '.json';

export function modelUrls({ model, format }: KittenSettings) {
  const root = `https://huggingface.co/KittenML/kitten-tts-2-${model}/resolve/${SPEECH_MODELS[model].revision}/`;
  return {
    weights: root + `kitten_tts_2_${model}${model === 'mini' ? '' : '_fr'}${format === 'int4' ? '_int4' : ''}.onnx`,
    vocab: root + 'vocab.json',
    voices: root + 'voices_fr.npz',
  };
}

export const runtimeUrls = Object.keys(TTS_RUNTIME_FILES).map(ttsRuntimeUrl);
export const speechAssets = (settings: SpeechSettings) => settings.engine === 'reverb'
  ? [reverbWeights(settings.format), REVERB_CODEC, REVERB_TOKENIZER, ...Object.keys(REVERB_VOICES).map(voice => reverbVoice(voice as ReverbSettings['voice']))]
  : [...runtimeUrls, ...Object.values(modelUrls(settings))];
