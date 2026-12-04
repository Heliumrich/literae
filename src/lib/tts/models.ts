import { TTS_RUNTIME_FILES, ttsRuntimeUrl } from './assets.mjs';
import { kittenModelRoot, kittenWeightsName, REVERB_CODEC, REVERB_TOKENIZER, reverbVoice, reverbWeights } from './model-assets.mjs';

export { REVERB_CODEC, REVERB_TOKENIZER, reverbVoice, reverbWeights };

export const SPEECH_MODELS = {
  mini: {
    label: 'Mini', size: { int8: '83', int4: '48' },
    voices: { julien: 'Julien', louis: 'Louis', mathis: 'Mathis', etienne: 'Étienne', antoine: 'Antoine', camille: 'Camille', chloe: 'Chloé', manon: 'Manon' },
  },
  nano: {
    label: 'Nano', size: { int8: '17', int4: '9' },
    voices: { gabriel: 'Gabriel', nicolas: 'Nicolas', juliette: 'Juliette' },
  },
  pico: {
    label: 'Pico', size: { int8: '8', int4: '4' },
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

export function modelUrls({ model, format }: KittenSettings) {
  const root = kittenModelRoot(model);
  return {
    weights: root + kittenWeightsName(model, format),
    vocab: root + 'vocab.json',
    voices: root + 'voices_fr.npz',
  };
}

export const runtimeUrls = Object.keys(TTS_RUNTIME_FILES).map(ttsRuntimeUrl);
export const speechAssets = (settings: SpeechSettings) => settings.engine === 'reverb'
  ? [reverbWeights(settings.format), REVERB_CODEC, REVERB_TOKENIZER, ...Object.keys(REVERB_VOICES).map(voice => reverbVoice(voice as ReverbSettings['voice']))]
  : [...runtimeUrls, ...Object.values(modelUrls(settings))];
