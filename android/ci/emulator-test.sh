#!/usr/bin/env bash
set -e
find android -name '*.apk' | head -n 20
APK=$(find android -name '*.apk' -path '*debug*' | head -n 1)
if [ -z "$APK" ]; then APK=$(find android -name '*.apk' | head -n 1); fi
echo "Installing $APK"
test -n "$APK"
adb install -r "$APK"
adb shell mkdir -p /sdcard/Android/data/id.redy.museswitcher/files
adb push synthetic-backup.musebackup /data/local/tmp/test-import.musebackup
adb shell chmod 644 /data/local/tmp/test-import.musebackup
adb push synthetic-passphrase.txt /data/local/tmp/test-import.passphrase.txt
adb shell chmod 644 /data/local/tmp/test-import.passphrase.txt
adb logcat -c
adb shell "run-as id.redy.museswitcher mkdir -p files" || true
adb shell "run-as id.redy.museswitcher cp /sdcard/Android/data/id.redy.museswitcher/files/test-import.musebackup files/test-import.musebackup" || echo run-as-copy-backup-failed
adb shell "run-as id.redy.museswitcher cp /sdcard/Android/data/id.redy.museswitcher/files/test-import.passphrase.txt files/test-import.passphrase.txt" || echo run-as-copy-pass-failed
adb shell "run-as id.redy.museswitcher ls -la files" || true
adb shell am force-stop id.redy.museswitcher || true
adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER id.redy.museswitcher || true
adb shell am start -n id.redy.museswitcher/.MainActivity || adb shell monkey -p id.redy.museswitcher -c android.intent.category.LAUNCHER 1
sleep 5
adb shell dumpsys window windows | grep -E "mCurrentFocus|mFocusedApp" || true
sleep 15
adb shell pidof id.redy.museswitcher || (echo "App process not running after launch"; adb logcat -d | tail -n 200; exit 1)
if adb logcat -d | grep -E "FATAL EXCEPTION|Process: id.redy.museswitcher.*has died"; then echo "Crash detected in logcat"; adb logcat -d | tail -n 200; exit 1; fi
adb exec-out screencap -p > emulator-screenshot.png
echo "Smoke test passed: app launched and stayed alive"
found=0; for i in $(seq 1 24); do adb shell uiautomator dump /sdcard/ui-dump.xml > /dev/null 2>&1 || true; adb pull /sdcard/ui-dump.xml ui-dump.xml > /dev/null 2>&1 || true; adb shell "run-as id.redy.museswitcher cat files/state.json" > app-state.json 2>/dev/null || true; if grep -q "Akun Uji Emulator" ui-dump.xml app-state.json 2>/dev/null; then found=1; echo "Import-flow: synthetic account visible after $((i*5))s of polling"; break; fi; sleep 5; done
adb exec-out screencap -p > emulator-import-screenshot.png
if [ "$found" != "1" ]; then echo "Import-flow FAILED: 'Akun Uji Emulator' not in UI hierarchy"; echo "--- app-state.json ---"; cat app-state.json 2>/dev/null || true; echo "--- ui-dump.xml ---"; cat ui-dump.xml 2>/dev/null || true; echo "--- external files dir ---"; adb shell ls -la /sdcard/Android/data/id.redy.museswitcher/files/ || true; echo "--- test-import logcat ---"; adb logcat -d | grep -i "test-import" || true; echo "--- logcat tail ---"; adb logcat -d | tail -n 200; exit 1; fi
adb shell pidof id.redy.museswitcher || (echo "App died during import"; adb logcat -d | tail -n 200; exit 1)
if adb logcat -d | grep -E "FATAL EXCEPTION|Process: id.redy.museswitcher.*has died"; then echo "Crash detected during import"; adb logcat -d | tail -n 200; exit 1; fi
echo "Import-flow test passed: synthetic backup imported in-app, account on screen"
