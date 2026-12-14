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

// Native file picker: Android WebView ignores <input type=file> taps
// (Realme 8 Pro field video), so in-app picking must go through the
// dialog plugin; web preview keeps the plain input fallback.
// v0.1.2 regression: Rust-side app.dialog().pick_file() is
// non-contextual and its errors are swallowed to None upstream, so the
// tap was silently dead. The JS plugin command path is contextual
// (launches from this webview's Activity) and rejects on error.
test('native backup picker uses contextual JS dialog command, web fallback kept', () => {
  assert.match(libRs, /tauri_plugin_dialog::init\(\)/);
  assert.match(libRs, /tauri_plugin_fs::init\(\)/);
  assert.match(libRs, /async fn read_backup_file/);
  assert.match(libRs, /read_to_string\(file_path\)/);
  assert.doesNotMatch(libRs, /app\.dialog()/);
  assert.match(capabilities, /"dialog:allow-open"/);
  assert.match(capabilities, /"allow-read-backup-file"/);
  const picker = mainJs.slice(mainJs.indexOf('function pickBackupNative'));
  assert.match(picker, /invoke\('plugin:dialog\|open'/);
  assert.match(picker, /pickerMode: 'document'/);
  assert.match(picker, /invoke\('read_backup_file'/);
  assert.match(picker, /backupContentCache = picked\.content/);
  // Only intercept the label inside Tauri; browser preview uses input.
  assert.match(mainJs, /if \(!tauriInvoke\) return; \/\/ web preview/);
  assert.match(html, /class="file-picker" for="backupFile"/);
});

// v0.1.2 field failure was silent: no toast, no picker, guard stuck.
// Every tap must show diagnostics and the guard must always reset.
test('picker tap always gives visible diagnostics and cannot stick', () => {
  const picker = mainJs.slice(mainJs.indexOf('function pickBackupNative'));
  assert.match(picker, /showToast\('Membuka pemilih file…'\)/);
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
