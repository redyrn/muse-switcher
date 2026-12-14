const COMMANDS: &[&str] = &["pick_backup_file", "read_backup_file"];

fn main() {
  tauri_plugin::Builder::new(COMMANDS)
    .android_path("android")
    .try_build()
    .expect("failed to build tauri-plugin-backup-picker");
}
