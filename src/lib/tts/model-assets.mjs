import { TTS_ASSET_PATH } from './assets.mjs';

const modelPath = TTS_ASSET_PATH + 'models/v1/';
const kittenRevisions = {
  mini: '8e89ae2a718ee4bb893c67d67657e520e6112faf',
  nano: '0843ae614780b04e4260c91b601e374c4b81250d',
  pico: 'a5632deac7d92f6178db814d933eba746a97f2dc',
};
const reverbSource = 'https://huggingface.co/software-mansion/Reverb-TTS/resolve/9e9eb5673cded5a27d7731cbe52c7c9ff568e2b2/';
const codecSource = 'https://huggingface.co/software-mansion/higgs-audio-v2-tokenizer-Reverb/resolve/e0d9ccd2935d7f953764a83b09444dc0677a44a0/combined/safetensors/d8e8/model.safetensors';

export const kittenModelRoot = model => modelPath + 'kitten/' + model + '/';
export const kittenWeightsName = (model, format) =>
  'kitten_tts_2_' + model + (model === 'mini' ? '' : '_fr') + (format === 'int4' ? '_int4' : '') + '.onnx';

const reverbRoot = modelPath + 'reverb/';
export const REVERB_CODEC = reverbRoot + 'codec.safetensors';
export const REVERB_TOKENIZER = reverbRoot + 'tokenizer.json';
export const reverbWeights = format => reverbRoot + format + '.safetensors';
export const reverbVoice = voice => reverbRoot + voice + '.json';

/** @type {Record<string, string>} */
export const TTS_MODEL_SOURCES = {
  ...Object.fromEntries(Object.entries(kittenRevisions).flatMap(([model, revision]) => {
    const source = 'https://huggingface.co/KittenML/kitten-tts-2-' + model + '/resolve/' + revision + '/';
    const names = [kittenWeightsName(model, 'int8'), kittenWeightsName(model, 'int4'), 'vocab.json', 'voices_fr.npz'];
    return names.map(name => [kittenModelRoot(model) + name, source + name]);
  })),
  [REVERB_CODEC]: codecSource,
  [REVERB_TOKENIZER]: reverbSource + 'model/tokenizer.json',
  [reverbWeights('int4')]: reverbSource + 'model/runntime/int4/model.safetensors',
  [reverbWeights('int8')]: reverbSource + 'model/runntime/int8/model.safetensors',
  [reverbVoice('fr_male_standard')]: reverbSource + 'voices/fr_male_standard.json',
  [reverbVoice('fr_female_standard')]: reverbSource + 'voices/fr_female_standard.json',
};
