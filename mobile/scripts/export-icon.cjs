// Optional artwork export. The normal Capacitor build uses the checked-in PNGs.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { buildSync } = require('esbuild');
const { writeFileSync } = require('node:fs');
const { resolve } = require('node:path');

async function exportIcon() {
  const bundle = buildSync({
    stdin: {
      resolveDir: resolve(__dirname, '../src/app'),
      contents: `
        import { FaceRenderer } from './components/robot-face/face-renderer';
        import { FaceMotion } from './components/robot-face/face-motion';
        import { EmotionService } from './services/emotion.service';

        const pose = new EmotionService().getPreset('neutral');
        pose.mouthCurve = 12;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1280;
        // Keep the brows and smile legible when the launcher scales down to 48dp.
        new FaceRenderer(canvas.getContext('2d'), 2).draw(new FaceMotion(pose));
        window.faceCanvas = canvas;
      `,
    },
    bundle: true,
    write: false,
  });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const pngs = await page.evaluate(() => {
      // Frame 240 of the renderer's 320 units in the visible 72dp launcher area.
      const fg = document.createElement('canvas');
      fg.width = fg.height = 960;
      fg.getContext('2d').drawImage(window.faceCanvas, -160, -120);

      const tab = document.createElement('canvas');
      tab.width = tab.height = 64;
      const ctx = tab.getContext('2d');
      ctx.beginPath();
      ctx.roundRect(0, 0, 64, 64, 16);
      ctx.clip();
      const bg = ctx.createLinearGradient(0, 0, 0, 64);
      bg.addColorStop(0, '#26455f');
      bg.addColorStop(1, '#101b2c');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, 64, 64);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(fg, 0, 0, 64, 64);
      return [fg, tab].map(c => c.toDataURL().split(',')[1]);
    });
    writeFileSync(resolve(__dirname, '../../images/robopet-icon.png'), Buffer.from(pngs[0], 'base64'));
    writeFileSync(resolve(__dirname, '../src/assets/icon/favicon.png'), Buffer.from(pngs[1], 'base64'));
  } finally {
    await browser.close();
  }
}

exportIcon().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
