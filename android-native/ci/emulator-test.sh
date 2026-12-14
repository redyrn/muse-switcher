#!/usr/bin/env bash
set -euo pipefail
APK=$(find android-native/app/build/outputs/apk/debug -name '*.apk' | head -n 1)
echo "Installing $APK"
adb install -r "$APK"
adb shell am start -n id.redy.museswitcher.nativeapp/.MainActivity
sleep 8
PID=$(adb shell pidof id.redy.museswitcher.nativeapp || true)
if [ -z "$PID" ]; then
  echo "::error::App not running after launch"
  adb logcat -d | tail -100
  exit 1
fi
echo "Smoke test passed: app launched and stayed alive (pid $PID)"
adb exec-out screencap -p > emulator-screenshot.png || true
