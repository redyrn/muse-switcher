//! Generate (or verify) a SYNTHETIC Windows-format backup for the emulator
//! import-flow test. Never use with real data: payload, salt and IV are
//! fixed test constants (see `encrypt_backup_envelope`).
//!
//! Usage:
//!   make_synthetic_backup <output.musebackup> <passphrase>
//!   make_synthetic_backup --verify <file.musebackup> <passphrase>
//!
//! CI generates the file on the host, pushes it to the emulator's
//! app-specific external files dir, and the debug build imports it through
//! the real in-app import path (see `take_test_import` in src-tauri).

use std::process::ExitCode;

fn main() -> ExitCode {
  let args: Vec<String> = std::env::args().collect();
  match args.as_slice() {
    [_, flag, file, passphrase] if flag == "--verify" => {
      let content = match std::fs::read_to_string(file) {
        Ok(c) => c,
        Err(e) => {
          eprintln!("cannot read {file}: {e}");
          return ExitCode::FAILURE;
        }
      };
      match muse_backup_core::import_backup_blocking(content, passphrase.clone()) {
        Ok(result) => {
          println!(
            "verify ok: {} accounts, {} groups, first alias: {}",
            result.accounts.len(),
            result.groups.len(),
            result
              .accounts
              .first()
              .map(|a| a.alias.as_str())
              .unwrap_or("-")
          );
          ExitCode::SUCCESS
        }
        Err(e) => {
          eprintln!("verify failed: {e}");
          ExitCode::FAILURE
        }
      }
    }
    [_, output, passphrase] => {
      // 150_000 iterations = the real Windows backup value, so the
      // emulator test exercises production-strength PBKDF2, not a shortcut.
      let env = match muse_backup_core::encrypt_backup_envelope(
        &muse_backup_core::synthetic_payload(),
        passphrase,
        150_000,
      ) {
        Ok(env) => env,
        Err(e) => {
          eprintln!("generate failed: {e}");
          return ExitCode::FAILURE;
        }
      };
      let text = serde_json::to_string_pretty(&env).expect("envelope serializes");
      if let Err(e) = std::fs::write(output, text) {
        eprintln!("cannot write {output}: {e}");
        return ExitCode::FAILURE;
      }
      println!("wrote synthetic backup to {output}");
      ExitCode::SUCCESS
    }
    _ => {
      eprintln!("usage: make_synthetic_backup <output> <passphrase>");
      eprintln!("       make_synthetic_backup --verify <file> <passphrase>");
      ExitCode::FAILURE
    }
  }
}
