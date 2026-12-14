//! Pure backup-import logic for Muse Switcher Android.
//!
//! Extracted from the Tauri crate so it can be unit-tested on any host
//! (`cargo test -p muse-backup-core`) without Tauri system dependencies
//! (webkit/gtk on Linux) or an Android target. This is the Testing gate
//! for the field failures Redy hit: import stuck, wrong passphrase,
//! malformed backup files.
//!
//! Format: exact Windows app backup/sync envelope
//! (`muse-switcher-backup-v1`): PBKDF2-HMAC-SHA256 deriving an
//! AES-256-GCM key from the user's backup passphrase.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hmac::Hmac;
use pbkdf2::pbkdf2;
use serde::Serialize;
use serde_json::Value;
use sha2::Sha256;

pub const BACKUP_FORMAT: &str = "muse-switcher-backup-v1";

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedAccount {
  pub id: String,
  pub alias: String,
  pub email: Option<String>,
  pub display_name: Option<String>,
  pub auth_state: String,
  pub has_cookies: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedGroup {
  pub id: String,
  pub name: String,
  pub member_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
  pub accounts: Vec<ImportedAccount>,
  pub groups: Vec<ImportedGroup>,
  pub cookie_account_count: usize,
  pub source: String,
}

pub fn decrypt_backup_envelope(env: &Value, passphrase: &str) -> Result<Value, String> {
  if passphrase.is_empty() {
    return Err("Masukkan kata sandi backup dari aplikasi Windows".into());
  }
  let get_str = |key: &str| {
    env
      .get(key)
      .and_then(|v| v.as_str())
      .ok_or_else(|| format!("File backup tidak lengkap ({key})"))
  };
  let salt = B64.decode(get_str("salt")?).map_err(|_| "Salt backup rusak")?;
  let iv = B64.decode(get_str("iv")?).map_err(|_| "IV backup rusak")?;
  let tag = B64.decode(get_str("tag")?).map_err(|_| "Tag backup rusak")?;
  let ct = B64
    .decode(get_str("ciphertext")?)
    .map_err(|_| "Isi backup rusak")?;
  if iv.len() != 12 || tag.len() != 16 {
    return Err("Header enkripsi backup tidak valid".into());
  }
  let iterations = env
    .get("iterations")
    .and_then(|v| v.as_u64())
    .unwrap_or(150_000)
    .max(10_000) as u32;
  let mut key = [0u8; 32];
  let _ = pbkdf2::<Hmac<Sha256>>(passphrase.as_bytes(), &salt, iterations, &mut key);
  let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "Gagal menyiapkan dekripsi")?;
  let mut combined = Vec::with_capacity(ct.len() + tag.len());
  combined.extend_from_slice(&ct);
  combined.extend_from_slice(&tag);
  let plain = cipher
    .decrypt(Nonce::from_slice(&iv), combined.as_ref())
    .map_err(|_| "Kata sandi salah atau file backup rusak")?;
  serde_json::from_slice::<Value>(&plain).map_err(|_| "Isi backup tidak bisa dibaca".to_string())
}

pub fn parse_payload(payload: &Value, source: &str) -> Result<ImportResult, String> {
  let accounts_raw = payload
    .get("accounts")
    .and_then(|v| v.as_array())
    .cloned()
    .unwrap_or_default();
  let cookies_map = payload.get("accountCookies").and_then(|v| v.as_object());
  let mut cookie_account_count = 0usize;
  let mut accounts = Vec::new();
  for (i, item) in accounts_raw.iter().enumerate() {
    let id = item
      .get("id")
      .and_then(|v| v.as_str())
      .map(|s| s.to_string())
      .unwrap_or_else(|| format!("imported-{}", i + 1));
    let alias = item
      .get("alias")
      .or_else(|| item.get("name"))
      .and_then(|v| v.as_str())
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty())
      .unwrap_or_else(|| format!("Akun {}", i + 1));
    let email = item
      .get("email")
      .and_then(|v| v.as_str())
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty());
    let display_name = item
      .get("displayName")
      .and_then(|v| v.as_str())
      .map(|s| s.trim().to_string())
      .filter(|s| !s.is_empty());
    let auth_state = item
      .get("authState")
      .and_then(|v| v.as_str())
      .unwrap_or("unknown")
      .to_string();
    let has_cookies = cookies_map
      .and_then(|m| m.get(&id))
      .and_then(|v| v.as_array())
      .map(|a| !a.is_empty())
      .unwrap_or(false);
    if has_cookies {
      cookie_account_count += 1;
    }
    accounts.push(ImportedAccount {
      id,
      alias,
      email,
      display_name,
      auth_state,
      has_cookies,
    });
  }
  let groups = payload
    .get("groupChats")
    .and_then(|v| v.as_array())
    .map(|arr| {
      arr
        .iter()
        .enumerate()
        .map(|(i, g)| ImportedGroup {
          id: g
            .get("id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("group-{}", i + 1)),
          name: g
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("Grup")
            .to_string(),
          member_count: g
            .get("members")
            .and_then(|v| v.as_array())
            .map(|m| m.len())
            .unwrap_or(0),
        })
        .collect()
    })
    .unwrap_or_default();
  if accounts.is_empty() {
    return Err("Tidak ada akun ditemukan di file itu".into());
  }
  Ok(ImportResult {
    accounts,
    groups,
    cookie_account_count,
    source: source.to_string(),
  })
}


/// Encrypt a payload into a Windows-format envelope. Exists for tests and
/// the synthetic-backup generator (emulator import-flow test); the app
/// itself only decrypts. Salt/IV are fixed synthetic constants — NEVER use
/// this to protect real data.
pub fn encrypt_backup_envelope(
  payload: &Value,
  passphrase: &str,
  iterations: u32,
) -> Result<Value, String> {
  let salt = [7u8; 16];
  let iv = [3u8; 12];
  let mut key = [0u8; 32];
  pbkdf2::<Hmac<Sha256>>(passphrase.as_bytes(), &salt, iterations, &mut key)
    .map_err(|_| "Gagal menyiapkan enkripsi uji")?;
  let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| "Gagal menyiapkan enkripsi uji")?;
  let plain = serde_json::to_vec(payload).map_err(|_| "Payload uji tidak valid")?;
  let combined = cipher
    .encrypt(Nonce::from_slice(&iv), plain.as_ref())
    .map_err(|_| "Gagal mengenkripsi payload uji")?;
  let (ct, tag) = combined.split_at(combined.len() - 16);
  Ok(serde_json::json!({
    "format": BACKUP_FORMAT,
    "version": 1,
    "kdf": "PBKDF2-HMAC-SHA256",
    "iterations": iterations,
    "cipher": "AES-256-GCM",
    "salt": B64.encode(salt),
    "iv": B64.encode(iv),
    "tag": B64.encode(tag),
    "ciphertext": B64.encode(ct),
    "createdAtMs": 0,
    "summary": {}
  }))
}

/// Synthetic payload for tests / emulator import-flow test. The alias is
/// asserted in the emulator UI hierarchy dump, so keep it stable.
pub const SYNTHETIC_ACCOUNT_ALIAS: &str = "Akun Uji Emulator";

pub fn synthetic_payload() -> Value {
  serde_json::json!({
    "accounts": [
      {"id": "uji-1", "alias": SYNTHETIC_ACCOUNT_ALIAS,
       "email": "uji@example.invalid", "displayName": SYNTHETIC_ACCOUNT_ALIAS,
       "authState": "ready"},
      {"id": "uji-2", "alias": "Akun Uji Kedua",
       "email": "uji2@example.invalid", "authState": "idle"}
    ],
    "accountCookies": {
      "uji-1": [{"name": "session", "value": "synthetic"}],
      "uji-2": []
    },
    "groupChats": [
      {"id": "grp-uji", "name": "Grup Uji Emulator", "members": ["uji-1", "uji-2"]}
    ]
  })
}

pub fn import_backup_blocking(content: String, passphrase: String) -> Result<ImportResult, String> {
  let value: Value =
    serde_json::from_str(&content).map_err(|_| "File tidak bisa dibaca (bukan JSON valid)")?;
  if value.get("format").and_then(|v| v.as_str()) == Some(BACKUP_FORMAT) {
    let payload = decrypt_backup_envelope(&value, &passphrase)?;
    return parse_payload(&payload, "backup-windows");
  }
  if value.is_array() {
    let wrapped = serde_json::json!({ "accounts": value });
    return parse_payload(&wrapped, "json-akun");
  }
  if value.get("accounts").is_some() {
    return parse_payload(&value, "json-akun");
  }
  Err("Format file tidak dikenal. Pakai file .musebackup dari aplikasi Windows".into())
}


#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  /// Synthetic payload only — never real backup data in tests.
  fn sample_payload() -> Value {
    json!({
      "accounts": [
        {"id": "acc-1", "alias": "Satu", "email": "satu@example.invalid",
         "displayName": "Akun Satu", "authState": "ready"},
        {"id": "acc-2", "alias": "Dua", "email": "dua@example.invalid",
         "authState": "idle"}
      ],
      "accountCookies": {
        "acc-1": [{"name": "session", "value": "synthetic"}],
        "acc-2": []
      },
      "groupChats": [
        {"id": "grp-1", "name": "Grup Uji", "members": ["acc-1", "acc-2"]}
      ]
    })
  }

  /// Build a Windows-format envelope with the identical crypto stack.
  /// Low iteration count (floor is 10_000 in decrypt) keeps tests fast.
  fn encrypt_envelope(payload: &Value, passphrase: &str) -> Value {
    encrypt_backup_envelope(payload, passphrase, 10_000).unwrap()
  }

  #[test]
  fn backup_envelope_round_trip() {
    let env = encrypt_envelope(&sample_payload(), "kata-sandi-uji");
    let content = serde_json::to_string(&env).unwrap();
    let result = import_backup_blocking(content, "kata-sandi-uji".into()).unwrap();
    assert_eq!(result.source, "backup-windows");
    assert_eq!(result.accounts.len(), 2);
    assert_eq!(result.accounts[0].alias, "Satu");
    assert_eq!(result.accounts[0].email.as_deref(), Some("satu@example.invalid"));
    assert!(result.accounts[0].has_cookies);
    assert!(!result.accounts[1].has_cookies);
    assert_eq!(result.cookie_account_count, 1);
    assert_eq!(result.groups.len(), 1);
    assert_eq!(result.groups[0].name, "Grup Uji");
    assert_eq!(result.groups[0].member_count, 2);
  }

  #[test]
  fn wrong_passphrase_is_rejected() {
    let env = encrypt_envelope(&sample_payload(), "kata-sandi-uji");
    let content = serde_json::to_string(&env).unwrap();
    let err = import_backup_blocking(content, "salah".into()).unwrap_err();
    assert!(err.contains("Kata sandi salah"), "unexpected error: {err}");
  }

  #[test]
  fn empty_passphrase_is_rejected() {
    let env = encrypt_envelope(&sample_payload(), "kata-sandi-uji");
    let err = decrypt_backup_envelope(&env, "").unwrap_err();
    assert!(err.contains("Masukkan kata sandi"), "unexpected error: {err}");
  }

  #[test]
  fn plain_json_accounts_import() {
    let content = json!([
      {"id": "a1", "alias": "Manual", "email": "manual@example.invalid"}
    ])
    .to_string();
    let result = import_backup_blocking(content, String::new()).unwrap();
    assert_eq!(result.source, "json-akun");
    assert_eq!(result.accounts.len(), 1);
    assert_eq!(result.cookie_account_count, 0);
    assert!(result.groups.is_empty());
  }

  #[test]
  fn plain_json_object_accounts_import() {
    let content = json!({"accounts": [{"id": "a1", "name": "Dari Objek"}]}).to_string();
    let result = import_backup_blocking(content, String::new()).unwrap();
    assert_eq!(result.accounts[0].alias, "Dari Objek");
  }

  #[test]
  fn invalid_format_is_rejected() {
    let err = import_backup_blocking("{\"bukan\": \"backup\"}".into(), "x".into()).unwrap_err();
    assert!(err.contains("Format file tidak dikenal"), "unexpected error: {err}");
  }

  #[test]
  fn non_json_is_rejected() {
    let err = import_backup_blocking("ini bukan json".into(), "x".into()).unwrap_err();
    assert!(err.contains("bukan JSON valid"), "unexpected error: {err}");
  }

  #[test]
  fn empty_accounts_is_rejected() {
    let err = parse_payload(&json!({"accounts": []}), "uji").unwrap_err();
    assert!(err.contains("Tidak ada akun"), "unexpected error: {err}");
  }

  #[test]
  fn truncated_envelope_is_rejected() {
    let env = json!({"format": BACKUP_FORMAT, "salt": "AA=="});
    let err = decrypt_backup_envelope(&env, "kata-sandi-uji").unwrap_err();
    assert!(err.contains("tidak lengkap"), "unexpected error: {err}");
  }

  #[test]
  fn synthetic_backup_round_trip_at_windows_iterations() {
    // Same payload + iteration count the emulator import-flow test uses,
    // so the generated .musebackup is proven importable before CI pushes
    // it to the emulator.
    let env = encrypt_backup_envelope(&synthetic_payload(), "kata-sandi-uji-emulator", 150_000)
      .unwrap();
    let content = serde_json::to_string(&env).unwrap();
    let result = import_backup_blocking(content, "kata-sandi-uji-emulator".into()).unwrap();
    assert_eq!(result.accounts.len(), 2);
    assert_eq!(result.accounts[0].alias, SYNTHETIC_ACCOUNT_ALIAS);
    assert_eq!(result.groups.len(), 1);
    assert_eq!(result.groups[0].name, "Grup Uji Emulator");
  }
}
