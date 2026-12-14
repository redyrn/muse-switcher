// Regression tests for the field failures Redy hit on-device:
// 1. File picker only offered TeraBox/Terminal (accept filter too narrow).
// 2. Import file unreadable (URI permission expired before read).
// 3. Import stuck (no timeout, decrypt on main thread — Rust side).
// Static guards: cheap, no deps, run with `node --test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'src/index.html'), 'utf8');
const mainJs = readFileSync(join(root, 'src/main.js'), 'utf8');
const libRs = readFileSync(join(root, 'src-tauri/src/lib.rs'), 'utf8');
const capabilities = readFileSync(join(root, 'src-tauri/capabilities/default.json'), 'utf8');
const cargoToml = readFileSync(join(root, 'src-tauri/Cargo.toml'), 'utf8');
const pluginKt = readFileSync(join(root, 'plugins/backup-picker/android/src/main/java/id/redy/museswitcher/backuppicker/BackupPickerPlugin.kt'), 'utf8');
const pluginManifest = readFileSync(join(root, 'plugins/backup-picker/android/src/main/AndroidManifest.xml'), 'utf8');
const pluginRs = readFileSync(join(root, 'plugins/backup-picker/src/lib.rs'), 'utf8');
const workflow = readFileSync(join(root, '../.github/workflows/build-android.yml'), 'utf8');
const tauriConf = readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8');

test('file picker accepts any file type (system file manager appears)', () => {
  assert.match(html, /id="backupFile"[^>]*accept="\*\/\*"/s);
  assert.doesNotMatch(html, /accept="\.musebackup/);
});

test('backup file is read immediately on selection, not on import click', () => {
  assert.match(mainJs, /backupContentCache/);
  const changeHandler = mainJs.slice(mainJs.indexOf("addEventListener('change'"));
  assert.match(changeHandler, /file\.text\(\)|readAsText/);
  // Import path must consume the cache, not re-read the File object.
  assert.match(mainJs, /Promise\.resolve\(backupContentCache\)/);
});

test('import has a timeout so UI cannot hang forever', () => {
  assert.match(mainJs, /Promise\.race/);
  assert.match(mainJs, /60000/);
});

test('decrypt runs off the main thread (spawn_blocking)', () => {
  assert.match(libRs, /spawn_blocking/);
  assert.match(libRs, /async fn import_backup/);
});

test('user data is never rendered via innerHTML', () => {
  assert.doesNotMatch(mainJs, /\.innerHTML\s*=/);
});

// Emulator import-flow test hook: must stay debug-only and must reuse the
// real import path, otherwise the emulator proof means nothing.
test('test import hook is debug-only in Rust (release returns None)', () => {
  assert.match(libRs, /fn take_test_import/);
  assert.match(libRs, /#\[cfg\(not\(any\(debug_assertions, feature = "test-import"\)\)\)\]/);
  assert.match(libRs, /test-import\.musebackup/);
});

test('frontend test import reuses real runImport path', () => {
  const hook = mainJs.slice(mainJs.indexOf('function checkTestImport'));
  assert.match(hook, /take_test_import/);
  assert.match(hook, /backupContentCache = request\.content/);
  assert.match(hook, /runImport\(\)/);
  // Hook runs only after state load, so merge is not overwritten.
  assert.match(mainJs, /state = loaded;\s*\n\s*render\(\);\s*\n\s*checkTestImport\(\);/);
});

// Native file picker: Android WebView ignores <input type=file> taps and
// tauri-plugin-dialog (ACTION_GET_CONTENT, errors swallowed to None)
// stayed dead on the Realme 8 Pro through v0.1.3. Custom Kotlin plugin:
// storage runtime permission first (Redy's explicit request), then SAF
// ACTION_OPEN_DOCUMENT launched contextually, content read immediately.
test('native backup picker uses custom SAF plugin, web fallback kept', () => {
  assert.match(libRs, /tauri_plugin_backup_picker::init\(\)/);
  assert.doesNotMatch(libRs, /tauri_plugin_dialog|tauri_plugin_fs/);
  assert.match(capabilities, /"backup-picker:allow-pick-backup-file"/);
  assert.doesNotMatch(capabilities, /dialog:allow-open/);
  const picker = mainJs.slice(mainJs.indexOf('function pickBackupNative'));
  assert.match(picker, /invoke\('plugin:backup-picker\|pick_backup_file'\)/);
  assert.match(mainJs, /backupContentCache = picked\.content/);
  assert.match(mainJs, /if \(!tauriInvoke\) return; \/\/ web preview/);
  assert.match(html, /class="file-picker" for="backupFile"/);
  // Contextual launch from the tapped webview's Activity.
  assert.match(pluginRs, /run_mobile_plugin_with_webview_async/);
  assert.match(pluginRs, /register_android_plugin/);
});

test('storage permission declared, requested before picker, denial still picks', () => {
  assert.match(pluginManifest, /READ_EXTERNAL_STORAGE/);
  assert.match(pluginManifest, /maxSdkVersion="32"/);
  assert.match(pluginKt, /Permission\(strings = \[Manifest\.permission\.READ_EXTERNAL_STORAGE\], alias = "storage"\)/);
  assert.match(pluginKt, /requestPermissionForAliases\(arrayOf\("storage"\)/);
  assert.match(pluginKt, /SDK_INT <= 32/);
  assert.match(pluginKt, /"not-required"/);
  // Denied still launches SAF picker; result reports the denial.
  const cb = pluginKt.slice(pluginKt.indexOf('fun storagePermissionResult'));
  assert.match(cb, /"denied"/);
  assert.match(cb, /launchPicker\(invoke\)/);
  assert.match(pluginKt, /ACTION_OPEN_DOCUMENT/);
  assert.match(pluginKt, /openInputStream/);
  // Frontend explains denial in Indonesian.
  assert.match(mainJs, /Izin penyimpanan ditolak/);
  // CI gate proves the permission merged into the APK.
  assert.match(workflow, /Verify storage permission in APK/);
  assert.match(workflow, /READ_EXTERNAL_STORAGE/);
});

// v0.1.2 field failure was silent: no toast, no picker, guard stuck.
// Every tap must show diagnostics and the guard must always reset.
test('picker tap always gives visible diagnostics and cannot stick', () => {
  const picker = mainJs.slice(mainJs.indexOf('function pickBackupNative'));
  assert.match(picker, /showToast\('Meminta izin penyimpanan…'\)/);
  assert.match(picker, /Tidak ada file dipilih/);
  assert.match(picker, /180000/);
  assert.match(picker, /pickingBackup = false/);
});

// Tentang text drifted (v0.1.0 while APK was 0.1.2); keep all in sync.
test('version is consistent across Cargo, tauri.conf, and Tentang', () => {
  const cargo = cargoToml.match(/^version = "([0-9.]+)"/m)[1];
  assert.match(tauriConf, new RegExp('"version":"' + cargo.replace(/\./g, '\\.') + '"'));
  assert.match(html, new RegExp('Muse Switcher Android v' + cargo.replace(/\./g, '\\.')));
});

// v0.1.4 field evidence (Realme 8 Pro): OPEN_DOCUMENT has no handler
// ("No Activity found to handle Intent"). Fallback chain must exist:
// OPEN_DOCUMENT -> GET_CONTENT chooser -> built-in Download/Documents
// list the user taps, then read_backup_file reads it.
test('picker fallback chain when system picker missing', () => {
  assert.match(pluginKt, /ACTION_OPEN_DOCUMENT/);
  assert.match(pluginKt, /ACTION_GET_CONTENT/);
  assert.match(pluginKt, /createChooser/);
  assert.match(pluginKt, /ActivityNotFoundException/);
  assert.match(pluginKt, /MediaStore\.Downloads/);
  assert.match(pluginKt, /DIRECTORY_DOWNLOADS/);
  assert.match(pluginKt, /DIRECTORY_DOCUMENTS/);
  assert.match(pluginKt, /fun readBackupFile/);
  assert.match(pluginRs, /read_backup_file/);
  assert.match(capabilities, /"backup-picker:allow-read-backup-file"/);
  assert.match(html, /id="fallbackFilesDialog"/);
  assert.match(mainJs, /showFallbackFiles/);
  assert.match(mainJs, /invoke\('plugin:backup-picker\|read_backup_file'/);
  assert.match(mainJs, /folder Download/);
});
