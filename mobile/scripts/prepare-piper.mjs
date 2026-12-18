// The official single-threaded WASM distribution preloads a demo voice.
// Keep the runtime and eSpeak resources, and load the selected voice at run time.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir, readFile, writeFile, copyFile, stat, mkdtemp, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const version = '1.12.29';
const name = `sherpa-onnx-wasm-simd-${version}-vits-piper-en_US-libritts_r-medium`;
const url = `https://github.com/k2-fsa/sherpa-onnx/releases/download/v${version}/${name}.tar.bz2`;
const sha256 = 'f1e53882c204041397f2da405d4be18dfb2defa26c1c9e805838d42e4aa60e7a';
const cache = fileURLToPath(new URL('../.cache/piper/', import.meta.url));
const archive = cache + name + '.tar.bz2';
const output = cache + 'runtime/';
const main = 'sherpa-onnx-wasm-main-tts';
const files = [main + '.js', main + '.data', main + '.wasm', 'sherpa-onnx-tts.js'];
const stamp = cache + 'prepared-' + version;
const buildScript = await stat(fileURLToPath(import.meta.url));
const prepared = await stat(stamp).catch(() => null);
if (prepared && prepared.mtimeMs >= buildScript.mtimeMs &&
    (await Promise.all(files.map(file => stat(output + file).catch(() => null)))).every(file => file?.size)) {
  process.exit(0);
}

await mkdir(output, {recursive: true});
const cached = await readFile(archive).catch(() => null);
let bytes = cached;
if (!bytes) {
  console.log(`Downloading sherpa-onnx ${version}…`);
  const response = await fetch(url);
  if (!response.ok) throw Error(`sherpa-onnx: HTTP ${response.status}`);
  bytes = Buffer.from(await response.arrayBuffer());
}
if (createHash('sha256').update(bytes).digest('hex') !== sha256) {
  throw Error(`Invalid sherpa-onnx archive. Remove ${archive} and retry.`);
}
if (!cached) await writeFile(archive, bytes);
const staging = await mkdtemp(cache + 'extract-');
try {
  execFileSync('tar', ['-xjf', archive, '-C', staging], {stdio: 'inherit'});
  await prepareRuntime(staging + '/' + name + '/');
} finally {
  await rm(staging, {recursive: true, force: true});
}

async function prepareRuntime(source) {
  const loader = await readFile(source + main + '.js', 'utf8');
  const data = await readFile(source + main + '.data');
  const metadata = loader.match(/loadPackage\((\{"files":.*?\})\)/)?.[1];
  if (!metadata) throw Error('Missing Emscripten package index');

  const parts = [];
  const index = {files: [], remote_package_size: 0};
  for (const {filename, start, end} of JSON.parse(metadata).files) {
    if (!filename.startsWith('/espeak-ng-data/')) continue;
    if (filename.endsWith('_dict') && !/\/(en|ru)_dict$/.test(filename)) continue;
    const offset = index.remote_package_size;
    parts.push(data.subarray(start, end));
    index.remote_package_size += end - start;
    index.files.push({filename, start: offset, end: index.remote_package_size});
  }
  await writeFile(output + main + '.data', Buffer.concat(parts));
  await writeFile(output + main + '.js', loader.replace(metadata, JSON.stringify(index)));
  for (const file of [main + '.wasm', 'sherpa-onnx-tts.js']) await copyFile(source + file, output + file);
  await writeFile(stamp, sha256);
}
