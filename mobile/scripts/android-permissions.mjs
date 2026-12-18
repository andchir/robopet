import {copyFile, cp, mkdir, readFile, writeFile} from 'node:fs/promises';

const main = new URL('../android/app/src/main/', import.meta.url);
const manifest = new URL('AndroidManifest.xml', main);
const original = await readFile(manifest, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
});

if (original) {
  // Capacitor regenerates android/ on a fresh checkout. Keep the launcher
  // resources and the full-resolution artwork outside that directory.
  const drawable = new URL('res/drawable-xxxhdpi/', main);
  await mkdir(drawable, {recursive: true});
  await copyFile(new URL('../../images/robopet-icon.png', import.meta.url), new URL('robopet_head.png', drawable));
  await cp(new URL('../resources/android/res/', import.meta.url), new URL('res/', main), {recursive: true});

  let text = original
    .replace('android:icon="@mipmap/ic_launcher"', 'android:icon="@mipmap/robopet"')
    .replace('android:roundIcon="@mipmap/ic_launcher_round"', 'android:roundIcon="@mipmap/robopet"');
  for (const permission of ['RECORD_AUDIO', 'MODIFY_AUDIO_SETTINGS', 'CAMERA', 'INTERNET']) {
    if (!text.includes(`android.permission.${permission}`)) text = text.replace('</manifest>', `    <uses-permission android:name="android.permission.${permission}" />\n</manifest>`);
  }
  if (text !== original) await writeFile(manifest, text);
}
