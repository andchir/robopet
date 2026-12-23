# Android Build Guide — RoboPet

This guide explains how to build an Android APK for RoboPet. The app uses an
Ionic/Angular WebView and native Capacitor plugins. It can run without the
RoboPet backend. System recognition and online AI replies may use external services.

---

## Architecture Overview

```
┌──────────────────────────────────────────────┐
│                 Android APK                   │
│                                              │
│  ┌────────────────────────────────────────┐  │
│  │           Ionic / Angular WebView       │  │
│  │                                        │  │
│  │  GigaAmService  — STT via ONNX        │  │
│  │  (onnxruntime-web, runs locally)  │  │
│  │                                        │  │
│  │  NativeSpeechService — Web Speech API  │  │
│  │  (window.SpeechRecognition, online)    │  │
│  │                                        │  │
│  │  ChatService  — keyword-based chat     │  │
│  │  (en / ru, no network required)        │  │
│  │                                        │  │
│  │  EmotionService  — animated robot face │  │
│  └────────────────────────────────────────┘  │
│                                              │
│  Capacitor plugins:                          │
│  - Voice Recorder  (microphone input)        │
│  - Text-to-Speech  (voice output)            │
│  - Camera Preview  (viewfinder)              │
│  - Speech Recognition  (native STT)          │
└──────────────────────────────────────────────┘
```

### STT modes

The app supports three voice recognition modes, selectable in **Settings → Voice recognition mode**:

| Mode | Service | Internet required | Notes |
|------|---------|:-----------------:|-------|
| `gigaam` | `GigaAmService` (`onnxruntime-web`) | Only on download button | Optional. RU v3 and EN Multilingual models (~225 MB each) stay in IndexedDB for offline use. |
| `native` | `NativeSpeechService` (Web Speech API) | Yes | Browser default. Uses the Web Speech API when available. |
| `capacitor` | `CapacitorSpeechService` | Usually yes | Android default. Uses `SpeechRecognizer` via `AutoSpeechPlugin` for both push-to-talk and Auto. The system provider may send audio to a server. Offline support depends on installed language packs and the service. |

Roles never override the selected engine. For English lessons, Android system
recognition and Web Speech offer a **RU / EN** selector on the home screen.
It sets the language of the next recording and restarts Auto if active.
An unavailable recognizer reports an error without switching to GigaAM.

Older versions stored GigaAM as the default. On upgrade those settings use the
platform default until the user explicitly selects and saves GigaAM again.
With GigaAM selected, lessons use the multilingual `en` model. Pauses of at
least 400 ms separate phrases for independent decoding. Their text forms one
chat message.

### Voice flow (GigaAM mode)

1. User holds the mic button → `capacitor-voice-recorder` captures audio.
2. On release → `GigaAmService.transcribe()` resamples audio to 16 kHz and runs GigaAM ONNX inference locally in the WebView.
3. The recognised text goes to `ChatService.processMessage()` — TypeScript keyword matching, or the configured LLM API.
4. `ChatService` emits a `RobotResponse` with text and emotion; the robot face animates and TTS speaks the reply.

### Voice flow (native / capacitor modes)

1. User holds the mic button → recognition starts immediately (no audio buffering).
2. On release → `stopListening()` is called; the in-flight promise resolves with the final transcript.
3. Steps 3–4 are identical to GigaAM mode above.

In Android Auto mode, the native SpeechRecognizer keeps one service connection across phrases. Run `npx cap sync android` after changing [AutoSpeechPlugin.java](mobile/resources/android/AutoSpeechPlugin.java). The sync hook copies the plugin into the generated Android project and registers it in MainActivity.

---

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Node.js | ≥ 22 LTS | `node --version` |
| npm | ≥ 10 | bundled with Node |
| Angular CLI | ≥ 20 | installed locally via npm |
| Java JDK | 21 | Capacitor 8 compiles Java 21 sources. Set `JAVA_HOME` to the JDK directory. |
| Android SDK | Platform 36 and Build Tools 35.0.0 | Install via Android Studio's SDK Manager. |
| Git | any | |
| tar | with bzip2 support | Extracts the sherpa-onnx runtime on first build. |

> **Android SDK environment variables** — add these to your shell profile:
> ```bash
> export ANDROID_HOME=$HOME/Android/Sdk
> export PATH=$PATH:$ANDROID_HOME/tools:$ANDROID_HOME/platform-tools
> ```

---

## Step 1 — Clone and install dependencies

```bash
git clone <repo-url> robopet
cd robopet/mobile
npm ci
```

---

### Debug APK in one command

On Linux or macOS, run [`mobile/scripts/build-android-debug.sh`](mobile/scripts/build-android-debug.sh)
through npm from the `mobile/` directory after step 1. Repeat this command after changing the app.

```bash
npm run build:android:debug
```

npm adds the local Capacitor CLI (`cap`) to `PATH`. To run the shell script directly
from the repository root, change into `mobile/` first and include the same CLI on `PATH`.

```bash
cd mobile
PATH="$PWD/node_modules/.bin:$PATH" sh scripts/build-android-debug.sh
```

The script uses the current directory to find the project and its tools. If
`JAVA_HOME` is unset, it looks for `.cache/jdk-21/bin/javac`. On Linux it detects
`~/Android/Sdk` by default. For other SDK locations, set `ANDROID_HOME` to the SDK
directory before running the build.

The script runs `npm run build`, creates `android/` with `cap add android` on the
first build or updates it with `cap sync android`, then runs Gradle's
`:app:assembleDebug`. The first build needs internet access to download the
Piper runtime and Gradle dependencies unless they are already cached.

To pass options to Gradle, put them after `--` with npm or directly after the
script name with `sh`. Either example below limits Gradle to two workers.

```bash
npm run build:android:debug -- --max-workers=2
# Equivalent direct invocation from mobile/
PATH="$PWD/node_modules/.bin:$PATH" sh scripts/build-android-debug.sh --max-workers=2
```

On success the script prints the absolute path to the signed debug APK.
From `mobile/`, install it on a connected device with USB debugging enabled.

```bash
adb devices
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

The script handles steps 2–5 for a debug build. [Step 6](#step-6--install-and-run-on-a-device)
also covers installation from the repository root and viewing logs.

## Step 2 — Build the web assets manually

```bash
npm run build
```

This command outputs compiled assets to `mobile/www/`. Verify:

```bash
ls www/
# Should contain: index.html, main.*.js, polyfills.*.js, styles.*.css, assets/, ...
```

---

### Piper runtime

`npm start` and `npm run build` run `npm run prepare:piper` automatically.
The first run downloads an approximately 85 MB archive from the
[official sherpa-onnx release](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.29)
and checks its SHA-256. The script removes the example voice from the Emscripten
package and retains the single-threaded WASM runtime and English/Russian eSpeak
resources. The APK includes these files under `assets/public/assets/piper/`.
For offline builds keep `mobile/.cache/piper/` or put the verified
`sherpa-onnx-wasm-simd-1.12.29-vits-piper-en_US-libritts_r-medium.tar.bz2`
archive there first. Run `npm run prepare:piper` manually before using Angular CLI
directly on a new checkout.

## Step 3 — Add the Android Capacitor platform

```bash
# Only needed once per checkout
npx cap add android

# Sync web assets and plugins into the android/ project
npx cap sync android
```

This creates `mobile/android/` — a standard Android Gradle project that Android Studio can open directly.

---

## Step 4 — Check Android permissions

The `capacitor:sync:after` hook adds these permissions to `mobile/android/app/src/main/AndroidManifest.xml` automatically on add and sync.

```xml
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.RECORD_AUDIO" />
<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
<uses-permission android:name="android.permission.INTERNET" />
```

> The system speech provider and Web Speech may send audio to a server. GigaAM uses the network only for manual model downloads.

---

## Step 5 — Build the APK

### Debug build (for testing)

```bash
cd android  # from mobile/
./gradlew :app:assembleDebug
```

Output:

```
mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

### Release build (for distribution)

1. Generate a signing keystore (one-time):
   ```bash
   keytool -genkey -v \
     -keystore robopet-release.jks \
     -alias robopet \
     -keyalg RSA -keysize 2048 \
     -validity 10000
   ```

2. Add signing config to `mobile/android/app/build.gradle`:
   ```groovy
   android {
       signingConfigs {
           release {
               storeFile file("../robopet-release.jks")
               storePassword System.getenv("KEYSTORE_PASSWORD")
               keyAlias "robopet"
               keyPassword System.getenv("KEY_PASSWORD")
           }
       }
       buildTypes {
           release {
               signingConfig signingConfigs.release
               minifyEnabled false
           }
       }
   }
   ```

3. Build:
   ```bash
   cd mobile/android
   KEYSTORE_PASSWORD=<your-pass> KEY_PASSWORD=<your-pass> \
     ./gradlew assembleRelease
   ```

   Output: `mobile/android/app/build/outputs/apk/release/app-release.apk`

---

## Step 6 — Install and run on a device

Connect your Android device with **USB debugging** enabled, or start an emulator (x86_64 AVD). Run these commands from the repository root.

```bash
# Check connected devices
adb devices

# Install the debug APK
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk

# Stream logs
adb logcat -s "Capacitor"
```

You can also open the project directly in Android Studio and use **Run ▶** to build, deploy, and debug in one step:

```bash
cd mobile
npx cap open android
```

---

## Changing the App Version

The Android version is defined in **two files** that must be kept in sync manually — Capacitor does not propagate the version automatically.

### 1. `mobile/package.json`

The `version` field is the human-readable semantic version displayed in the app store and about screens.

```json
{
  "version": "1.2.0"
}
```

### 2. `mobile/android/app/build.gradle`

Two fields control the Android version:

| Field | Type | Purpose |
|-------|------|---------|
| `versionCode` | integer | Internal version number used by the Play Store and `adb`. **Must be strictly incremented** with every published release. |
| `versionName` | string | Human-readable version shown to the user (e.g. `"1.2.0"`). Should match `package.json`. |

```groovy
android {
    defaultConfig {
        versionCode 3          // increment by 1 for every release
        versionName "1.2.0"   // match package.json version
    }
}
```

> **Note:** `mobile/android/` is generated by `npx cap add android` and is not committed to git. After a fresh checkout or after deleting the android folder, re-create it with `npx cap add android` — the default `versionCode` and `versionName` will be reset and must be set again.

### Version update checklist

Before building a release APK:

- [ ] Update `"version"` in `mobile/package.json`
- [ ] Increment `versionCode` in `mobile/android/app/build.gradle`
- [ ] Set `versionName` in `mobile/android/app/build.gradle` to match `package.json`
- [ ] Run `npm run build:<locale>` + `npx cap sync android`
- [ ] Build with `./gradlew assembleRelease`

---

## Quick Reference — Full Build Sequence

```bash
# From the repository root
cd mobile
npm ci  # first build or after dependency changes
npm run build:android:debug
cd ..

# Deploy
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

> If you build the web assets manually with `npm run build`, run `npx cap sync android` before Gradle. The debug script handles this automatically.

---

## Troubleshooting

| Problem | Likely cause | Fix |
|---------|-------------|-----|
| WebView shows blank page | Web assets not synced | Re-run `npx cap sync android` |
| GigaAM model not loading | Download failed or local storage is full | Open Settings → Offline speech models and retry the download with internet access and free storage |
| Microphone permission denied | Runtime permission not granted | The app requests it on first mic button press; check App Settings on device |
| TTS not speaking | Language not installed on device | Install the required language pack in Android Settings → Text-to-Speech |
| Build error: SDK not found | `ANDROID_HOME` not set | Export `ANDROID_HOME` and add `platform-tools` to `PATH` |
| i18n strings not updated | XLIFF files out of sync | Run `npm run extract-i18n`, update `messages.ru.xlf`, rebuild |
| `invalid source release: 21` or `Unsupported class file major version` | Incompatible JDK | Use JDK 21 for Gradle (see below) |
| Speech recognition permission denied (`capacitor` mode) | Runtime permission not granted | The app requests it on first mic press; check App Settings → Permissions on the device |

### Fixing the Java version error

Set `JAVA_HOME` to JDK 21 before running the build. If you also use Android Studio, select JDK 21 as the Gradle JDK in its settings. You can pin the Gradle daemon to that JDK in `mobile/android/gradle.properties` as well.

```properties
org.gradle.java.home=/path/to/jdk-21
```

Find available JDKs:

```bash
# Debian / Ubuntu
update-java-alternatives -l

# macOS (Homebrew)
/usr/libexec/java_home -V
```

Example for Ubuntu with OpenJDK 21:

```properties
org.gradle.java.home=/usr/lib/jvm/java-1.21.0-openjdk-amd64
```

This setting only affects the Gradle daemon — your system `JAVA_HOME` stays unchanged.

## Offline speech on desktop and Android

Run `cd mobile && npm ci && npm start`, then open `http://localhost:4200` in a current Chrome/Edge browser. Microphone capture requires localhost or HTTPS. Choose GigaAM in Settings for offline recognition. Only this mode checks the model at startup and when the speech language changes. If it is missing, the download dialog opens automatically. Press Download model; there is no separate model selector. Settings → Offline speech models reopens the dialog for the currently selected language. The dialog shows progress and supports cancellation/retry. Download is never automatic. Select the matching speech language in Settings and save.

Russian uses the same GigaAM v3 E2E CTC int8 model and log-mel/CTC processing as [giga-pisar-android](https://github.com/moznoazachem/giga-pisar-android). English uses [GigaAM Multilingual CTC int8](https://huggingface.co/i2z1/gigaam-multilingual-ctc-onnx-int8), which also recognizes Russian but has moderate English accuracy. Both run in a Web Worker using locally bundled ONNX Runtime WASM (one thread, no COOP/COEP requirement). Audio is resampled to 16 kHz mono; long recordings are split near silence into chunks under 25 seconds. No audio is sent to an STT server. The old backend audio-upload endpoint has been removed; backend conversations accept `chat_message` text.

Each model is about 225 MB. Downloads are checked by size/SHA-256 and vocabulary shape before an atomic IndexedDB save. Incomplete downloads are not installed. The app requests persistent storage; clearing site/app data removes models. Desktop localhost ports and Android each have separate storage and need their own download. An offline desktop session still needs the local dev server running; Android bundles the app and runtime in the APK. For offline replies, download the selected Piper voice or the shared Supertonic bundle, or install an offline system voice. A configured remote LLM still requires internet.

Hold the microphone button and release to recognize. On the first permission request, grant access and press again. In Auto, Google Speech (Web Speech) and the native Android SpeechRecognizer (Capacitor) each detect the end of an utterance using their own microphone session. Listening restarts after a silence timeout or an empty result. If the microphone is busy, the app retries once after 500 ms. Both Android modes display partial results when available. Each update replaces the current hypothesis, including corrected or retracted words. Only the final text goes to chat. A new listening cycle keeps the previous text visible until speech is recognized.

GigaAM uses energy-based pause detection in Auto. Speech lasting at least 280 ms followed by 800 ms of silence finishes the utterance and generates a reply. Background noise can affect detection. GigaAM requests acoustic echo cancellation and noise suppression on the shared microphone stream.

All three modes keep listening during replies. Sound alone cannot interrupt playback or cancel a pending online answer. Auto waits for a word that differs from the robot’s speech. It accepts a final word, a word followed by another token, a stable repeated hypothesis, or a clear interruption command such as “stop” or “стоп”. Only final text goes to chat. Disabling Auto discards pending recognition.

During replies, GigaAM also checks up to two seconds of recent microphone audio roughly every 750 ms. It skips checks while the worker is busy with another preview and still uses the full recording after the pause. Android and Web Speech use the recognition results their engines provide.

Echo filtering compares recognized words with overlapping and recently played replies. It can remove matching phrases around a user command. It does not identify a speaker by voice. Repeating the robot’s words may be filtered, and background speech or a badly mistranscribed echo can still be accepted.

To check on a phone, try both Android recognition options and GigaAM with a long answer. Rustle paper during playback, then interrupt midway with a new question. Let the next answer finish in silence. Check for one reply per question, the complete last word, and no response to the robot's voice. Repeat with headphones to isolate loudspeaker feedback.

`npm run build && npx cap sync android` copies all local worker/WASM assets to Android. Use a current Android System WebView with WebAssembly SIMD support. `npm run test:stt` checks feature extraction/CTC/chunking; the voice-button and VAD Jasmine specs cover pause timing, quick release, duplicate events, speech interruption, echo filtering, and stopping Auto during recognition.

Android permissions are added automatically by the `capacitor:sync:after` hook, including microphone permission. The generated `mobile/android/` project stays outside Git; the hook is kept in the repository so a clean checkout can recreate it.

### Verifying installed models on Android

Use the same application ID, signing key and Capacitor origin (`https://localhost`)
for updates. Install with `adb install -r` or Android Studio without uninstalling.
Changing the dev server URL or clearing app data creates an empty model store.
WebView may also reclaim storage under disk pressure if it denies the persistent
storage request.

1. Download GigaAM for each language, one Piper voice per language and the shared
   Supertonic bundle. Wait for the ready message after each download.
2. Disable networking and force-stop RoboPet, then reopen it. Switch languages
   and engines in Settings. Each installed model should show as ready in its
   download dialog. Preview the two downloaded Piper voices.
3. Build again and install with `adb install -r`. Repeat step 2. A new voice or
   a different pinned model version needs a separate download.

For a real browser check, place the ONNX and `tokens.txt` files from the pinned
`csukuangfj/vits-piper-en_US-amy-medium` and `csukuangfj/vits-piper-ru_RU-denis-medium`
Hugging Face repositories in one fixture directory. Name them `en_US-amy.onnx`,
`en_US-amy.txt`, `ru_RU-denis.onnx` and `ru_RU-denis.txt`.

Optional browser checks (with Playwright available):

```bash
# After npm run build; set PLAYWRIGHT_MODULE / CHROME_PATH if installed elsewhere.
PIPER_FIXTURE_DIR=/path/to/fixtures node scripts/piper.browser.cjs
node scripts/browser-stt.cjs
# For real model inference, provide ru.onnx, ru-vocab.txt, ru.f32 and/or
# en.onnx, en-vocab.txt, en.f32 in a local fixture folder. PCM is 16 kHz mono float32.
STT_FIXTURE_DIR=/path/to/fixtures node scripts/recognition.browser.cjs ru
STT_FIXTURE_DIR=/path/to/fixtures node scripts/recognition.browser.cjs en
```

The real-model check validates the downloaded bytes against the production checksum, saves to IndexedDB, blocks external HTTPS access and runs WASM inference on the PCM fixture. Fixture models and recordings are not committed.
