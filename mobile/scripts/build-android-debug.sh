#!/bin/sh
set -eu

if [ -z "${JAVA_HOME:-}" ] && [ -x "$PWD/.cache/jdk-21/bin/javac" ]; then
    export JAVA_HOME="$PWD/.cache/jdk-21"
fi
if [ -z "${ANDROID_HOME:-}" ] && [ -d "$HOME/Android/Sdk" ]; then
    export ANDROID_HOME="${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}"
fi

npm run build
if [ -d android ]; then
    cap sync android
else
    # Capacitor also syncs the plugins and web assets on the first add.
    cap add android
fi

android/gradlew -p android :app:assembleDebug "$@"
echo "APK: $PWD/android/app/build/outputs/apk/debug/app-debug.apk"
