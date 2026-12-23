# RoboPet

![RoboPet](https://github.com/andchir/robopet/blob/main/images/screenshot3.png?raw=true)

A mobile robot-pet companion app. The phone displays an animated robot face that sees through the camera, listens via microphone, and talks back using text-to-speech — with offline GigaAM speech recognition on desktop and Android, plus an optional AI backend on your local network.

**Frontend** — Ionic 8 + Angular 20 + Capacitor 8 (Android / iOS / browser).
**Backend** — Python FastAPI + Socket.IO with keyword-based conversation and a placeholder vision service. Vision/ML packages are not needed by the current implementation.

## Prerequisites

- Node.js 22 LTS, npm 10+, tar with bzip2 support
- Python 3.11+
- An OpenAI-compatible API key (optional; configure it in the app for online AI responses)

## Running in Development

### Backend

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

cp .env.example .env
# edit .env if you need to change backend server or robot defaults

uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

The server starts at `http://0.0.0.0:8000`.

### Frontend

```bash
cd mobile
npm ci
npm start
```

Opens at `http://localhost:4200`. For online AI responses, open **Settings → AI assistant**
and enter the API base URL, API key, and model. These settings are saved on the device
and used directly by the frontend. Backend `.env` settings do not configure API access;
the optional backend provides local keyword-based replies and needs no API key.

**History size** limits how many recent messages the app sends to the API.
The default is 30, counting each user message and assistant reply separately,
including the current question. The system prompt is always sent separately.
Set the limit to 1 to omit previous messages. Saving a smaller limit discards
older messages from the current conversation.

To run on a physical device:

```bash
npm run build
npx cap sync
npx cap open android   # or: npx cap open ios
```

Then build and run from Android Studio / Xcode.

Choose a recognizer under **Settings → Voice recognition mode** and tap
**Save**. All roles use your selection. Android defaults to the system
recognizer and browsers default to Web Speech. Both may send audio to the
recognition provider and require internet access. Previously saved system
and Web Speech selections are preserved.

GigaAM runs only when explicitly selected. To keep using it after upgrading
from a version that enabled it automatically, select **GigaAM** again and save.
Download the offline model once when prompted. Hold the microphone button
to speak, or enable **Auto** to send each phrase after a pause.

### Build a debug APK

With JDK 21 and the [Android SDK prerequisites](BUILD.md#prerequisites) installed,
run these commands from the repository root on Linux or macOS.

```bash
cd mobile
npm ci  # first build or after dependency changes
npm run build:android:debug
```

This runs [build-android-debug.sh](mobile/scripts/build-android-debug.sh) and
prints the path to `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.
See [BUILD.md](BUILD.md#debug-apk-in-one-command) for direct shell invocation,
Gradle options and installation.

### Offline AI speech with Piper

Choose **Settings → Language**, select **Piper** under **AI voice**,
then choose a voice. Russian offers Ирина, Руслан, Денис and Дмитрий.
English offers Amy, Ryan, Lessac and Joe. Use **Download / check Piper voice**
or **Listen** to open the download dialog for a missing voice. Press
**Download model** (about 63 MB), close the dialog and tap **Listen**.
**Save** applies the engine to robot replies and remembers the voice for each
language separately. Switching languages or engines keeps installed voices.

The app verifies the selected ONNX model and its matching tokens before storing
them together in IndexedDB. Synthesis runs in a local worker using the CPU.
The [sherpa-onnx runtime](https://github.com/k2-fsa/sherpa-onnx/releases/tag/v1.12.29)
and eSpeak NG pronunciation data ship with the app. Model revisions and hashes
are pinned in `mobile/src/app/services/piper-voices.ts`. Check individual
[voice model cards](https://huggingface.co/rhasspy/piper-voices/tree/main)
and runtime licenses before redistribution.

### Offline AI speech with Supertonic 3

Supertonic 3 is the default TTS engine. Settings retain **System voice** as an
alternative and provide ten Supertonic presets (M1–M5, F1–F5), plus Listen/Stop.
The preview uses the currently selected language and voice before saving.
Save applies these choices to AI replies. If the bundle is missing, speaking
opens its download dialog; downloading starts only when the user presses Download.
The approximately 401 MB bundle supports both Russian and English and all presets.
Verified files are kept in IndexedDB; interrupted downloads reuse completed files.
No Python packages or inference server are required. ONNX Runtime WASM is bundled
locally and runs in a worker on desktop browsers and Android WebView.
Clearing app/site storage removes downloaded models.

Model: https://huggingface.co/supertone-oss-archive/supertonic-3
(pinned revision in `mobile/src/assets/supertonic/manifest.mjs`, OpenRAIL-M).
Text processing is adapted from Supertone's MIT example; license is included in
`mobile/src/assets/supertonic/LICENSE`.

Real browser inference check (official files downloaded outside the repository):
`MODEL_DIR=/path/to/files PLAYWRIGHT_MODULE=/path/to/playwright node mobile/scripts/supertonic.browser.cjs`.
Build the frontend first. The check verifies model checksums and synthesizes RU/M1
and EN/F1 with networking disabled. Android hardware still needs device validation.

### Robot roles

Choose **Settings → Robot role** and press **Save**. Standard, Funny friend,
Psychologist, Family psychologist, Motivator, Teacher, English teacher and Alien have their own
local replies in English and Russian. Changing the active role or its instructions
starts a new conversation.

**English teacher** uses English for examples and speaking practice, explains
grammar in the learner’s language and gently corrects one mistake at a time.
Ask for English-only practice to keep the conversation in English.

With Android system recognition or Web Speech, select **RU** or **EN** next to the microphone
before speaking. Switching during Auto discards the unfinished phrase and starts
listening in the new language. The interface and voice settings stay unchanged.
For automatic bilingual recognition, select **GigaAM**. Its English model
(about 225 MB) covers both languages offline. A brief pause between languages
helps recognition.

The robot switches pronunciation within a reply, reading Latin text in English
and Cyrillic text in Russian. Piper uses the saved voice for each language,
so download both voices. Supertonic keeps the selected voice style across
languages. System speech requires both languages on the device.

For **Custom role**, describe how the robot should speak and behave. The app
remembers the description on the device even when you switch to a preset.
While Custom role is active, every online message, including greetings, goes to
the configured AI provider with the description. If the API is unavailable,
the app uses standard local replies.

### Local answers and API availability

Without a network connection or complete API settings, chat uses lightweight local
responses and does not call the API. A failed/invalid API response or a 12-second
timeout also falls back locally and disables further API attempts. Reconnecting
permits another attempt after connection/server failures; saving API settings
resets the block, including authentication/configuration errors. No background
health checks run.

When API access is available, local intents require whole-word phrase matches
covering at least 75% of the utterance, with only polite words or the robot's name
outside the match. Long phrases with only one or two matched words and questions
with additional substantive words go to the API. Offline matching is more
permissive. Tests: `src/app/services/chat.service.spec.ts` in the mobile app.
