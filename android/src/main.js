'use strict';

/* Muse Switcher Android — frontend prototipe v0.1.5 (vanilla JS).
 *
 * Contract with the Rust backend (Tauri 2):
 *   invoke('load_state')                        -> string | null (JSON)
 *   invoke('save_state', { state: string })     -> void
 *   invoke('import_backup', { content, passphrase })
 *     -> { accounts: [{ id, alias, email, displayName, authState, hasCookies }],
 *          groups: [{ id, name, memberCount }],
 *          cookieAccountCount: number, source: string }
 *     or throws an error string.
 *   invoke('plugin:backup-picker|pick_backup_file')
 *     -> { name, content, permission, cancelled }
 *     (custom Kotlin plugin: storage permission request + SAF
 *     ACTION_OPEN_DOCUMENT; Android WebView ignores <input type=file>
 *     taps and tauri-plugin-dialog stayed dead on Realme 8 Pro)
 *   invoke('open_muse')  -> opens muse.ai child webview below the top 64px
 *   invoke('close_muse') -> closes it
 *
 * When the Tauri global API is absent (browser preview) state falls back to
 * localStorage and native actions report that they need the Android app.
 *
 * All user data is rendered with textContent / DOM APIs only — never
 * innerHTML — so imported aliases/emails cannot inject markup.
 */

(function () {
  var STORAGE_KEY = 'muse-switcher-android-state-v1';
  var MAX_BACKUP_BYTES = 50 * 1024 * 1024;

  var tauriInvoke =
    window.__TAURI__ &&
    window.__TAURI__.core &&
    typeof window.__TAURI__.core.invoke === 'function'
      ? window.__TAURI__.core.invoke
      : null;

  function invoke(command, args) {
    if (!tauriInvoke) {
      return Promise.reject(new Error('Fitur ini hanya tersedia di aplikasi Android.'));
    }
    return tauriInvoke(command, args);
  }

  /* ---------------- State ---------------- */

  var state = { accounts: [], groups: [], lastOpenedAccountId: null };
  var currentTab = 'accounts';
  var openAccountId = null;
  var importing = false;
  var backupContentCache = null; // dibaca segera saat file dipilih (izin URI Android bisa kedaluwarsa)
  var backupFileNameCache = '';

  function asString(value) {
    return typeof value === 'string' ? value : '';
  }

  function sanitizeAccount(raw, fallbackSource) {
    if (!raw || typeof raw !== 'object') return null;
    var email = asString(raw.email).trim();
    var alias = asString(raw.alias).trim();
    var displayName = asString(raw.displayName).trim();
    var id = asString(raw.id).trim();
    if (!id && email) id = 'email:' + email.toLowerCase();
    if (!id) return null;
    return {
      id: id,
      alias: alias,
      email: email,
      displayName: displayName,
      authState: asString(raw.authState).trim(),
      hasCookies: raw.hasCookies === true,
      source:
        raw.source === 'manual' || raw.source === 'import'
          ? raw.source
          : fallbackSource === 'manual'
            ? 'manual'
            : 'import',
    };
  }

  function sanitizeGroup(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var name = asString(raw.name).trim();
    var id = asString(raw.id).trim() || (name ? 'group:' + name.toLowerCase() : '');
    if (!id) return null;
    var count = Number(raw.memberCount);
    if (!Number.isFinite(count) || count < 0) count = 0;
    return { id: id, name: name, memberCount: Math.floor(count) };
  }

  function sanitizeState(raw) {
    var clean = { accounts: [], groups: [], lastOpenedAccountId: null };
    if (!raw || typeof raw !== 'object') return clean;
    if (Array.isArray(raw.accounts)) {
      raw.accounts.forEach(function (item) {
        var account = sanitizeAccount(item, 'import');
        if (account) clean.accounts.push(account);
      });
    }
    if (Array.isArray(raw.groups)) {
      raw.groups.forEach(function (item) {
        var group = sanitizeGroup(item);
        if (group) clean.groups.push(group);
      });
    }
    clean.lastOpenedAccountId = asString(raw.lastOpenedAccountId) || null;
    return clean;
  }

  function loadState() {
    if (tauriInvoke) {
      return invoke('load_state').then(function (raw) {
        if (typeof raw === 'string' && raw) return sanitizeState(JSON.parse(raw));
        if (raw && typeof raw === 'object') return sanitizeState(raw);
        return sanitizeState(null);
      });
    }
    try {
      var stored = window.localStorage.getItem(STORAGE_KEY);
      return Promise.resolve(stored ? sanitizeState(JSON.parse(stored)) : sanitizeState(null));
    } catch (err) {
      return Promise.resolve(sanitizeState(null));
    }
  }

  function saveState() {
    var serialized = JSON.stringify(state);
    if (tauriInvoke) {
      return invoke('save_state', { state: serialized }).catch(function () {
        showToast('Gagal menyimpan data lokal.');
      });
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, serialized);
    } catch (err) {
      showToast('Gagal menyimpan data lokal.');
    }
    return Promise.resolve();
  }

  /* ---------------- DOM helpers ---------------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function $(id) {
    return document.getElementById(id);
  }

  var toastTimer = null;
  function showToast(message) {
    var toast = $('toast');
    toast.textContent = message;
    toast.hidden = false;
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.hidden = true;
    }, 3400);
  }

  function errorMessage(err, fallback) {
    if (typeof err === 'string' && err.trim()) return err.trim();
    if (err && typeof err.message === 'string' && err.message.trim()) return err.message.trim();
    return fallback;
  }

  /* ---------------- Avatar ---------------- */

  var AVATAR_COLORS = [
    ['#d97757', '#fff7f2'],
    ['#7fb069', '#14210f'],
    ['#6a9cc6', '#0f1d2b'],
    ['#b088c7', '#241430'],
    ['#e0a458', '#2b1c07'],
    ['#5fb3a9', '#0c2422'],
    ['#c76a7d', '#2b1016'],
    ['#8f9bb3', '#171d29'],
  ];

  function avatarFor(seedText, label) {
    var hash = 0;
    for (var i = 0; i < seedText.length; i += 1) {
      hash = (hash * 31 + seedText.charCodeAt(i)) >>> 0;
    }
    var colors = AVATAR_COLORS[hash % AVATAR_COLORS.length];
    var initial = '?';
    var chars = Array.from(label || '');
    for (var j = 0; j < chars.length; j += 1) {
      if (/[\p{L}\p{N}]/u.test(chars[j])) {
        initial = chars[j].toUpperCase();
        break;
      }
    }
    var avatar = el('span', 'avatar', initial);
    avatar.style.backgroundColor = colors[0];
    avatar.style.color = colors[1];
    avatar.setAttribute('aria-hidden', 'true');
    return avatar;
  }

  /* ---------------- Account / group rendering ---------------- */

  function accountDisplayName(account) {
    return account.displayName || account.alias || account.email || 'Akun tanpa nama';
  }

  var AUTH_STATE_LABELS = {
    connected: ['Terhubung di Windows', 'chip--warning'],
    ready: ['Terhubung di Windows', 'chip--warning'],
    working: ['Sedang bekerja di Windows', 'chip--warning'],
    warming: ['Sedang menyiapkan di Windows', 'chip--warning'],
    'warming-up': ['Sedang menyiapkan di Windows', 'chip--warning'],
    verifying: ['Sedang memverifikasi di Windows', 'chip--warning'],
    idle: ['Idle di Windows', 'chip--muted'],
    cold: ['Belum aktif di Windows', 'chip--muted'],
    disconnected: ['Terputus di Windows', 'chip--muted'],
    expired: ['Sesi Windows berakhir', 'chip--warning'],
    'logged-out': ['Belum login di HP', 'chip--muted'],
    logged_out: ['Belum login di HP', 'chip--muted'],
    'needs-login': ['Belum login di HP', 'chip--muted'],
    'login-required': ['Belum login di HP', 'chip--muted'],
    unknown: ['Belum login di HP', 'chip--muted'],
  };

  function statusChip(account) {
    var label;
    var variant;
    if (account.hasCookies) {
      label = 'Ada sesi dari Windows';
      variant = 'chip--session';
    } else {
      var mapped = AUTH_STATE_LABELS[account.authState.toLowerCase()];
      if (mapped) {
        label = mapped[0];
        variant = mapped[1];
      } else {
        label = 'Belum login di HP';
        variant = 'chip--muted';
      }
    }
    return el('span', 'chip ' + variant, label);
  }

  function renderAccounts() {
    var list = $('accountList');
    list.textContent = '';
    $('accountsEmpty').hidden = state.accounts.length > 0;

    state.accounts.forEach(function (account) {
      var name = accountDisplayName(account);
      var card = el('button', 'account-card');
      card.type = 'button';
      card.setAttribute('aria-label', 'Buka akun ' + name);
      card.dataset.accountId = account.id;

      card.appendChild(avatarFor(account.id + '|' + name, name));

      var info = el('span', 'card-info');
      info.appendChild(el('span', 'card-name', name));
      if (account.email && account.email !== name) {
        info.appendChild(el('span', 'card-email', account.email));
      }
      var meta = el('span', 'card-meta');
      meta.appendChild(statusChip(account));
      meta.appendChild(
        el('span', 'source-label', account.source === 'manual' ? 'Manual' : 'Impor')
      );
      if (state.lastOpenedAccountId === account.id) {
        meta.appendChild(el('span', 'last-opened-label', 'Terakhir dibuka'));
      }
      info.appendChild(meta);
      card.appendChild(info);

      var chevron = el('span', 'card-chevron', '›');
      chevron.setAttribute('aria-hidden', 'true');
      card.appendChild(chevron);

      card.addEventListener('click', function () {
        openAccount(account);
      });
      list.appendChild(card);
    });
  }

  function renderGroups() {
    var list = $('groupList');
    list.textContent = '';
    $('groupsEmpty').hidden = state.groups.length > 0;

    state.groups.forEach(function (group) {
      var name = group.name || 'Grup tanpa nama';
      var card = el('div', 'group-card');
      card.appendChild(avatarFor(group.id + '|' + name, name));
      var info = el('span', 'card-info');
      info.appendChild(el('span', 'card-name', name));
      info.appendChild(el('span', 'card-email', group.memberCount + ' anggota'));
      card.appendChild(info);
      list.appendChild(card);
    });
  }

  function renderHeaderSubtitle() {
    var subtitle = $('headerSubtitle');
    if (state.accounts.length === 0) {
      subtitle.textContent = 'Siapkan akun Muse kamu';
    } else {
      subtitle.textContent =
        state.accounts.length + ' akun • ' + state.groups.length + ' grup';
    }
  }

  function render() {
    renderAccounts();
    renderGroups();
    renderHeaderSubtitle();
  }

  /* ---------------- Tabs ---------------- */

  function switchTab(tab) {
    currentTab = tab;
    ['accounts', 'groups', 'settings'].forEach(function (name) {
      $('view-' + name).hidden = name !== tab;
      var button = $('tab-' + name);
      button.classList.toggle('is-active', name === tab);
      button.setAttribute('aria-selected', name === tab ? 'true' : 'false');
    });
    $('addAccountFab').hidden = tab !== 'accounts';
    window.scrollTo(0, 0);
  }

  /* ---------------- Open / close Muse ---------------- */

  function showAccountHeader(account) {
    $('openAccountName').textContent = accountDisplayName(account);
    $('openAccountSubtitle').textContent = account.email || 'muse.ai';
    $('headerNormal').hidden = true;
    $('headerAccount').hidden = false;
    document.body.classList.add('muse-open');
  }

  function hideAccountHeader() {
    document.body.classList.remove('muse-open');
    $('headerAccount').hidden = true;
    $('headerNormal').hidden = false;
  }

  function openAccount(account) {
    if (openAccountId) return;
    openAccountId = account.id;
    state.lastOpenedAccountId = account.id;
    saveState();
    renderAccounts();
    showAccountHeader(account);

    if (!tauriInvoke) {
      showToast('Mode pratinjau browser: halaman Muse tidak dibuka.');
      return;
    }
    invoke('open_muse').catch(function (err) {
      openAccountId = null;
      hideAccountHeader();
      showToast(errorMessage(err, 'Gagal membuka Muse. Coba lagi.'));
    });
  }

  function closeAccount() {
    var closingId = openAccountId;
    openAccountId = null;
    var done = function () {
      hideAccountHeader();
      if (closingId) {
        var cards = document.querySelectorAll('.account-card');
        for (var i = 0; i < cards.length; i += 1) {
          if (cards[i].dataset.accountId === closingId) {
            cards[i].focus({ preventScroll: true });
            break;
          }
        }
      }
    };
    if (!tauriInvoke) {
      done();
      return;
    }
    invoke('close_muse').then(done, function (err) {
      done();
      showToast(errorMessage(err, 'Gagal menutup halaman Muse.'));
    });
  }

  /* ---------------- Tambah akun manual ---------------- */

  function newManualId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return 'manual:' + window.crypto.randomUUID();
    }
    return 'manual:' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function openAddAccountDialog() {
    var dialog = $('addAccountDialog');
    $('addAccountForm').reset();
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
      $('manualAlias').focus();
    }
  }

  function submitAddAccount(event) {
    event.preventDefault();
    var alias = $('manualAlias').value.trim();
    var email = $('manualEmail').value.trim();
    if (!alias) {
      showToast('Isi nama / alias akun dulu.');
      $('manualAlias').focus();
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showToast('Format email sepertinya belum benar.');
      $('manualEmail').focus();
      return;
    }
    if (email) {
      var duplicate = state.accounts.some(function (account) {
        return account.email.toLowerCase() === email.toLowerCase();
      });
      if (duplicate) {
        showToast('Email itu sudah ada di daftar akun.');
        return;
      }
    }
    state.accounts.push({
      id: newManualId(),
      alias: alias,
      email: email,
      displayName: '',
      authState: '',
      hasCookies: false,
      source: 'manual',
    });
    saveState();
    render();
    $('addAccountDialog').close();
    showToast('Akun “' + alias + '” ditambahkan.');
  }

  /* ---------------- Impor backup ---------------- */

  function mergeImport(result) {
    var importedAccounts = [];
    if (result && Array.isArray(result.accounts)) {
      result.accounts.forEach(function (item) {
        var account = sanitizeAccount(item, 'import');
        if (account) {
          account.source = 'import';
          importedAccounts.push(account);
        }
      });
    }

    var byId = {};
    state.accounts.forEach(function (account) {
      byId[account.id] = account;
    });
    var added = 0;
    var updated = 0;
    importedAccounts.forEach(function (account) {
      if (byId[account.id]) {
        var existing = byId[account.id];
        existing.alias = account.alias;
        existing.email = account.email;
        existing.displayName = account.displayName;
        existing.authState = account.authState;
        existing.hasCookies = account.hasCookies;
        existing.source = 'import';
        updated += 1;
      } else {
        state.accounts.push(account);
        byId[account.id] = account;
        added += 1;
      }
    });

    var groups = [];
    if (result && Array.isArray(result.groups)) {
      result.groups.forEach(function (item) {
        var group = sanitizeGroup(item);
        if (group) groups.push(group);
      });
    }
    state.groups = groups;

    var cookieCount =
      result && Number.isFinite(Number(result.cookieAccountCount))
        ? Number(result.cookieAccountCount)
        : importedAccounts.filter(function (account) {
            return account.hasCookies;
          }).length;

    return {
      total: importedAccounts.length,
      added: added,
      updated: updated,
      groups: groups.length,
      cookieCount: cookieCount,
    };
  }

  function setImporting(value) {
    importing = value;
    var button = $('importButton');
    button.disabled = value;
    button.textContent = value ? 'Mengimpor…' : 'Impor sekarang';
  }

  function runImport() {
    if (importing) return;
    var fileInput = $('backupFile');
    var file = fileInput.files && fileInput.files[0];
    if (!backupContentCache) {
      showToast(file ? 'File belum selesai dibaca, coba pilih ulang file-nya.' : 'Pilih file backup dulu.');
      return;
    }
    if (backupContentCache.length > MAX_BACKUP_BYTES) {
      showToast('File backup terlalu besar (maksimal 50 MB).');
      return;
    }
    if (!tauriInvoke) {
      showToast('Impor hanya tersedia di aplikasi Android.');
      return;
    }

    var passphrase = $('backupPassphrase').value;
    setImporting(true);

    Promise.resolve(backupContentCache)
      .then(function (content) {
        return Promise.race([
          invoke('import_backup', { content: content, passphrase: passphrase }),
          new Promise(function (_, reject) {
            setTimeout(function () {
              reject(new Error('Impor kelamaan (lebih dari 60 detik). Coba lagi, pastikan kata sandi benar.'));
            }, 60000);
          })
        ]);
      })
      .then(function (result) {
        var summary = mergeImport(result);
        return saveState().then(function () {
          render();
          $('backupPassphrase').value = '';
          fileInput.value = '';
          backupContentCache = null;
          backupFileNameCache = '';
          $('backupFileName').textContent = 'Pilih file .musebackup / .json';
          document.querySelector('.file-picker').classList.remove('has-file');
          showToast(
            'Impor selesai: ' +
              summary.total +
              ' akun (' +
              summary.cookieCount +
              ' ada sesi dari Windows), ' +
              summary.groups +
              ' grup.'
          );
          switchTab('accounts');
        });
      })
      .catch(function (err) {
        showToast(errorMessage(err, 'Impor gagal. Periksa file dan kata sandi backup.'));
      })
      .then(function () {
        setImporting(false);
      });
  }

  /* ---------------- Hapus data lokal ---------------- */

  function deleteLocalData() {
    state = { accounts: [], groups: [], lastOpenedAccountId: null };
    saveState();
    render();
    $('deleteDataDialog').close();
    showToast('Data lokal di HP ini sudah dihapus.');
  }


  /* ---------------- Tes impor emulator (debug saja) ----------------
   * Backend `take_test_import` hanya aktif di build debug (CI emulator):
   * release selalu mengembalikan null, jadi jalur ini tidak pernah jalan
   * di APK yang dirilis. Kalau CI menaruh backup sintetis, impornya
   * dijalankan lewat runImport() yang sama persis dengan impor manual
   * (merge, render, simpan), bukan jalur pintas. */

  var testImportAttempts = 0;
  function checkTestImport() {
    if (!tauriInvoke) return;
    testImportAttempts += 1;
    if (window.__MUSE_TEST_IMPORT__ && window.__MUSE_TEST_IMPORT__.content) {
      var embedded = window.__MUSE_TEST_IMPORT__;
      window.__MUSE_TEST_IMPORT__ = null;
      backupContentCache = embedded.content;
      backupFileNameCache = 'test-import.musebackup';
      $('backupFileName').textContent = 'test-import.musebackup';
      document.querySelector('.file-picker').classList.add('has-file');
      $('backupPassphrase').value = embedded.passphrase || '';
      runImport();
      return;
    }
    invoke('take_test_import')
      .then(function (request) {
        if (!request || !request.content) {
          if (testImportAttempts < 12) setTimeout(checkTestImport, 5000);
          return;
        }
        backupContentCache = request.content;
        backupFileNameCache = 'test-import.musebackup';
        $('backupFileName').textContent = 'test-import.musebackup';
        document.querySelector('.file-picker').classList.add('has-file');
        $('backupPassphrase').value = request.passphrase || '';
        runImport();
      })
      .catch(function () {
        /* Hook tes tidak tersedia: abaikan, aplikasi jalan normal. */
      });
  }

  /* ---------------- Wiring ---------------- */

  function wireEvents() {
    document.querySelectorAll('.nav-tab').forEach(function (button) {
      button.addEventListener('click', function () {
        switchTab(button.dataset.tab);
      });
    });

    document.querySelectorAll('[data-goto-settings]').forEach(function (button) {
      button.addEventListener('click', function () {
        switchTab('settings');
      });
    });

    $('backButton').addEventListener('click', closeAccount);
    $('addAccountFab').addEventListener('click', openAddAccountDialog);
    $('emptyAddAccountButton').addEventListener('click', openAddAccountDialog);
    $('addAccountForm').addEventListener('submit', submitAddAccount);
    $('cancelAddAccount').addEventListener('click', function () {
      $('addAccountDialog').close();
    });
    $('cancelFallbackFiles').addEventListener('click', function () {
      $('fallbackFilesDialog').close();
    });

    // Native picker di aplikasi Android: WebView tidak membuka
    // <input type=file> saat label diketuk (temuan Realme 8 Pro).
    // Di pratinjau web (tanpa Tauri) label tetap membuka input file.
    var pickingBackup = false;
    function applyPickedBackup(picked) {
      if (picked.content.length > MAX_BACKUP_BYTES) {
        showToast('File backup terlalu besar (maksimal 50 MB).');
        return;
      }
      backupContentCache = picked.content;
      backupFileNameCache = picked.name || 'file backup';
      $('backupFileName').textContent = backupFileNameCache;
      document.querySelector('.file-picker').classList.add('has-file');
      if (picked.permission === 'denied') {
        showToast('Izin penyimpanan ditolak, tapi file tetap terbaca: ' + backupFileNameCache);
      } else {
        showToast('File dipilih: ' + backupFileNameCache);
      }
    }
    function showFallbackFiles(picked) {
      var files = picked.fallbackFiles || [];
      var list = $('fallbackFileList');
      list.replaceChildren();
      if (!files.length) {
        showToast('Tidak ada file .musebackup / .json di folder Download/Documents. Pindahkan file backup ke folder Download, lalu coba lagi.' +
          (picked.fallbackError ? ' (' + picked.fallbackError + ')' : ''));
        return;
      }
      files.forEach(function (file) {
        var item = document.createElement('button');
        item.type = 'button';
        item.className = 'fallback-file-item';
        var name = document.createElement('span');
        name.className = 'fallback-file-name';
        name.textContent = file.name;
        var meta = document.createElement('span');
        meta.className = 'fallback-file-meta';
        meta.textContent = (file.location || 'Download') +
          (file.size ? ' · ' + Math.max(1, Math.round(file.size / 1024)) + ' KB' : '');
        item.append(name, meta);
        item.addEventListener('click', function () {
          $('fallbackFilesDialog').close();
          showToast('Membaca file…');
          invoke('plugin:backup-picker|read_backup_file', { uri: file.uri })
            .then(function (read) {
              if (!read || !read.content) {
                showToast('File tidak bisa dibaca. Coba file lain.');
                return;
              }
              applyPickedBackup(read);
            })
            .catch(function (err) {
              showToast(errorMessage(err, 'File tidak bisa dibaca. Coba lagi.'));
            });
        });
        list.appendChild(item);
      });
      showToast('Pemilih file sistem tidak ada; menampilkan daftar file dari Download/Documents.');
      $('fallbackFilesDialog').showModal();
    }
    function pickBackupNative() {
      if (pickingBackup) return;
      pickingBackup = true;
      // Diagnostik terlihat: ketukan harus selalu memberi respons.
      showToast('Meminta izin penyimpanan…');
      // Plugin Kotlin khusus: minta izin penyimpanan dulu (Android <= 12),
      // lalu buka pemilih dokumen Android (SAF). Izin ditolak pun pemilih
      // tetap dibuka karena SAF memberi izin per file.
      var openPicker = invoke('plugin:backup-picker|pick_backup_file');
      var timed = Promise.race([
        openPicker,
        new Promise(function (resolve, reject) {
          setTimeout(function () {
            reject(new Error('Pemilih file tidak merespons. Coba ketuk lagi.'));
          }, 180000);
        }),
      ]);
      timed
        .then(function (picked) {
          if (picked && picked.fallbackFiles) {
            showFallbackFiles(picked);
            return;
          }
          if (!picked || picked.cancelled || !picked.content) {
            if (picked && picked.permission === 'denied') {
              showToast('Izin penyimpanan ditolak, dan tidak ada file dipilih. Ketuk lagi lalu izinkan, atau pilih file lewat pemilih dokumen.');
            } else {
              showToast('Tidak ada file dipilih.');
            }
            return;
          }
          // Isi file sudah dibaca plugin SEKARANG (izin URI tidak sempat
          // kedaluwarsa), sama seperti jalur input file di web.
          applyPickedBackup(picked);
        })
        .catch(function (err) {
          showToast(errorMessage(err, 'Pemilih file gagal dibuka. Coba lagi.'));
        })
        .then(function () {
          pickingBackup = false;
        });
    }
    var filePickerLabel = document.querySelector('.file-picker');
    filePickerLabel.addEventListener('click', function (event) {
      if (!tauriInvoke) return; // web preview: input file biasa
      event.preventDefault();
      pickBackupNative();
    });
    filePickerLabel.addEventListener('keydown', function (event) {
      if (!tauriInvoke) return;
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        pickBackupNative();
      }
    });

    $('backupFile').addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0];
      backupContentCache = null;
      backupFileNameCache = file ? file.name : '';
      $('backupFileName').textContent = file
        ? file.name
        : 'Pilih file .musebackup / .json';
      document.querySelector('.file-picker').classList.toggle('has-file', !!file);
      if (!file) return;
      if (file.size > MAX_BACKUP_BYTES) {
        showToast('File backup terlalu besar (maksimal 50 MB).');
        return;
      }
      // Baca SEKARANG selagi izin file masih segar; di Android WebView,
      // referensi file bisa kedaluwarsa sebelum tombol Impor ditekan.
      var read = file.text
        ? file.text()
        : new Promise(function (resolve, reject) {
            var reader = new FileReader();
            reader.onload = function () { resolve(String(reader.result || '')); };
            reader.onerror = function () { reject(reader.error); };
            reader.readAsText(file);
          });
      read.then(function (content) {
        if (backupFileNameCache === file.name) backupContentCache = content;
      }).catch(function () {
        showToast('File tidak bisa dibaca. Coba salin file ke folder Download lalu pilih dari sana.');
      });
    });

    $('togglePassphrase').addEventListener('click', function () {
      var input = $('backupPassphrase');
      var showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      this.textContent = showing ? 'Lihat' : 'Sembunyikan';
      this.setAttribute('aria-pressed', showing ? 'false' : 'true');
    });

    $('importButton').addEventListener('click', runImport);

    $('deleteDataButton').addEventListener('click', function () {
      var dialog = $('deleteDataDialog');
      if (typeof dialog.showModal === 'function') dialog.showModal();
    });
    $('cancelDeleteData').addEventListener('click', function () {
      $('deleteDataDialog').close();
    });
    $('confirmDeleteData').addEventListener('click', deleteLocalData);
  }

  /* ---------------- Init ---------------- */

  wireEvents();
  switchTab(currentTab);
  loadState()
    .then(function (loaded) {
      state = loaded;
      render();
      checkTestImport();
    })
    .catch(function () {
      state = sanitizeState(null);
      render();
      showToast('Gagal membaca data lokal.');
    });
})();
