// Classic worker for the official Emscripten build (importScripts, one CPU thread).
let controller;
let tts;
let activeVoice;

async function storage(model, operation, value) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('robopet-piper', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('voices');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('voices', operation === 'write' ? 'readwrite' : 'readonly');
      const store = tx.objectStore('voices');
      const key = model.id + '/' + model.revision;
      const request = operation === 'status' ? store.count(key)
        : operation === 'read' ? store.get(key) : store.put(value, key);
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

async function download(id, model, signal) {
  if (await storage(model, 'status')) return true;
  const name = model.id + '-medium';
  const base = `https://huggingface.co/csukuangfj/vits-piper-${name}/resolve/${model.revision}/`;
  async function fetchFile(file, size, sha) {
    const response = await fetch(base + file, {signal});
    if (!response.ok || !response.body) throw Error(`HTTP ${response.status}`);
    const bytes = new Uint8Array(size);
    const reader = response.body.getReader();
    let offset = 0;
    let lastProgress = 0;
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value.length > size - offset) {
        await reader.cancel();
        throw Error('Unexpected file size');
      }
      bytes.set(value, offset);
      offset += value.length;
      if (file !== 'tokens.txt' && offset - lastProgress >= size / 100) {
        postMessage({id, progress: offset / size * 0.96});
        lastProgress = offset;
      }
    }
    if (offset !== size) throw Error('Incomplete file');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, b => b.toString(16).padStart(2, '0')).join('') !== sha) {
      throw Error('Invalid checksum');
    }
    return bytes;
  }
  const tokens = await fetchFile('tokens.txt', model.tokens.size, model.tokens.sha);
  const bytes = await fetchFile(name + '.onnx', model.size, model.sha);
  signal.throwIfAborted();
  await storage(model, 'write', {bytes, tokens});
  return true;
}

async function initialize(model) {
  if (tts && activeVoice === model.id) return;
  const saved = await storage(model, 'read');
  if (!saved) throw Error('MODEL_MISSING');
  if (!self.Module) {
    const response = await fetch('runtime/sherpa-onnx-wasm-main-tts.data');
    if (!response.ok) throw Error('Missing eSpeak data');
    const data = await response.arrayBuffer();
    await new Promise((resolve, reject) => {
      self.Module = {
        locateFile: file => new URL('runtime/' + file, self.location.href).href,
        getPreloadedPackage: () => data,
        onRuntimeInitialized: resolve,
        onAbort: reason => reject(Error(String(reason))),
      };
      importScripts('runtime/sherpa-onnx-tts.js', 'runtime/sherpa-onnx-wasm-main-tts.js');
    });
  }
  if (tts) {
    tts.free();
    tts = undefined;
    Module.FS_unlink('/model.onnx');
    Module.FS_unlink('/tokens.txt');
  }
  Module.FS_createDataFile('/model.onnx', null, saved.bytes, true, false, true);
  Module.FS_createDataFile('/tokens.txt', null, saved.tokens, true, false, true);
  tts = createOfflineTts(Module, {
    offlineTtsModelConfig: {
      offlineTtsVitsModelConfig: {
        model: './model.onnx', tokens: './tokens.txt', dataDir: './espeak-ng-data',
        noiseScale: 0.667, noiseScaleW: 0.8, lengthScale: 1,
      },
      numThreads: 1, provider: 'cpu', debug: 0,
    },
    maxNumSentences: 1,
  });
  if (!tts.handle) throw Error('Piper initialization failed');
  activeVoice = model.id;
}

async function synthesize(text, model) {
  await initialize(model);
  // Limit peak memory on phones even for unpunctuated LLM replies.
  const chunks = text.match(/.{1,180}(?:\s|$)|.{1,180}/gsu) || [];
  const parts = [];
  for (const chunk of chunks) {
    if (!chunk.trim()) continue;
    const {samples} = tts.generate({text: chunk, sid: 0, speed: 1});
    if (samples.length) parts.push(samples);
  }
  if (!parts.length) throw Error('Empty synthesis');
  const audio = new Float32Array(parts.reduce((n, samples) => n + samples.length, 0));
  let offset = 0;
  for (const samples of parts) {
    audio.set(samples, offset);
    offset += samples.length;
  }
  return {audio, sampleRate: tts.sampleRate};
}

let queue = Promise.resolve();
self.onmessage = ({data}) => {
  const {id, type, model, text} = data;
  if (type === 'cancel') { controller?.abort(); return; }
  queue = queue.then(async () => {
    try {
      let result;
      if (type === 'status') result = !!await storage(model, 'status');
      else if (type === 'download') {
        controller = new AbortController();
        result = await download(id, model, controller.signal);
      } else if (type === 'synthesize') result = await synthesize(text, model);
      else throw Error('Unknown command');
      postMessage({id, result}, result?.audio ? [result.audio.buffer] : []);
    } catch (error) {
      postMessage({id, error: error.name === 'AbortError' ? 'CANCELLED' : String(error)});
    } finally { controller = undefined; }
  });
};
