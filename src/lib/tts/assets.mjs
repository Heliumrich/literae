// The same paths are used by the build, the player and the service worker.
export const TTS_ASSET_PATH = '/scriptorium/tts/';
const version = 'v1';
export const TTS_CACHE = 'literae-tts-' + version;

export const TTS_RUNTIME_FILES = {
  'ort.wasm.min.mjs': 'onnxruntime-web/dist/ort.wasm.min.mjs',
  'ort-wasm-simd-threaded.mjs': 'onnxruntime-web/dist/ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm': 'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
  'espeak-ng.js': '@echogarden/espeak-ng-emscripten/espeak-ng.js',
  'espeak-ng.data': '@echogarden/espeak-ng-emscripten/espeak-ng.data',
};
export const ttsRuntimeUrl = name => `${TTS_ASSET_PATH}${version}/${name}`;
