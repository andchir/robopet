// Run after npm run build with Playwright, Chrome and local Piper fixtures.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const root = path.resolve(__dirname, '../www');
const fixtures = process.env.PIPER_FIXTURE_DIR;
if (!fixtures) throw Error('Set PIPER_FIXTURE_DIR to the directory containing the voice files.');
const types = {'.js':'text/javascript', '.mjs':'text/javascript', '.wasm':'application/wasm',
  '.html':'text/html', '.json':'application/json', '.css':'text/css'};
const requests = [];
let offline = false;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // Dedicated workers bypass page.route in some Chrome versions. Rewrite
  // only the model host in the served copy and count actual HTTP requests.
  if (url.pathname === '/assets/piper/worker.js') {
    const source = fs.readFileSync(path.join(root, url.pathname), 'utf8');
    res.setHeader('Content-Type', 'text/javascript');
    res.end(source.replace('https://huggingface.co/', '/models/'));
    return;
  }
  let file = path.join(root, url.pathname === '/settings' ? 'index.html' : url.pathname);
  if (url.pathname.startsWith('/models/')) {
    requests.push(url.pathname);
    const match = url.pathname.match(/^\/models\/csukuangfj\/vits-piper-(en_US-amy|ru_RU-denis)-medium\/resolve\/[a-f0-9]{40}\/(.*)$/);
    if (!match || offline) { res.writeHead(404).end(); return; }
    file = path.join(fixtures, match[1] + (match[2] === 'tokens.txt' ? '.txt' : '.onnx'));
  }
  if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});

async function test() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({executablePath: process.env.CHROME_PATH || '/opt/google/chrome/chrome'});
  try {
    const page = await browser.newPage({viewport: {width: 390, height: 840}});
    page.setDefaultTimeout(90000);
    page.on('console', message => { if (message.type() === 'error') console.error(message.text()); });
    page.on('pageerror', console.error);
    await page.addInitScript(() => {
      localStorage.setItem('CapacitorStorage.sttMode', 'native');
      window.played = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        const samples = this.buffer.getChannelData(0);
        if (samples.some(v => Math.abs(v) > 0.01) && samples.every(Number.isFinite)) {
          window.played.push(this.buffer.duration);
        }
        return start.apply(this, args);
      };
    });
    await page.goto(origin + '/settings');
    const voiceSelect = page.locator('ion-select').filter({hasText: /Денис|Amy/});
    const select = value => (value.includes('_') ? voiceSelect : page.locator(`ion-select:has(ion-select-option[value="${value}"])`)).evaluate((el, value) => {
      el.value = value;
      el.dispatchEvent(new CustomEvent('ionChange', {detail: {value}, bubbles: true}));
    }, value);
    const button = text => page.locator('ion-button').filter({hasText: text});
    const play = async (count, label = /Listen/) => {
      await button(label).click();
      await page.waitForFunction(count => window.played.length === count, count, {timeout: 60000});
      console.log('Offline PCM durations (s)', await page.evaluate(() => window.played));
      await button(/Stop|Остановить/).click();
    };
    const download = async name => {
      await page.locator('ion-modal strong').filter({hasText: name}).waitFor();
      await button(/Download model/).click();
      await page.locator('ion-modal .model-ready, ion-modal [role=alert]').waitFor();
      assert.equal(await page.locator('ion-modal [role=alert]').count(), 0, 'Failed to install ' + name);
      await button(/Close/).click();
      await page.locator('ion-modal strong').waitFor({state: 'hidden'});
    };
    await button(/Listen/).waitFor();
    assert.equal(await page.locator('ion-select-option[value="piper"]').textContent(), 'Piper');
    await select('piper');
    await button(/check Piper/).click();
    assert.equal(requests.length, 0);
    await download('Amy');
    await play(1);
    await select('ru-RU');
    assert.equal(await page.locator('ion-select-option').filter({hasText: 'Amy'}).count(), 0);
    await select('ru_RU-denis');
    await button(/Listen/).click();
    await download('Денис');
    await play(2);
    await button(/Save/).click();
    await page.waitForFunction(() => localStorage.getItem('CapacitorStorage.ttsLang') === 'ru-RU');
    assert.equal(requests.length, 4);
    offline = true;
    await page.reload();
    await button(/проверить голос Piper/).waitFor();
    assert.equal(await voiceSelect.evaluate(el => el.value), 'ru_RU-denis');
    await play(1, /Прослушать/);
    assert.equal(requests.length, 4);
    console.log('PASS Piper language, download, preview, offline restart');
  } finally { await browser.close(); }
}

test().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
