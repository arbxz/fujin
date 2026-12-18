fn main() {
    // The app's own commands, so capabilities can grant them one by one. The
    // dashboard is a remote page (127.0.0.1), and Tauri only lets a remote
    // page call commands a capability names.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["update_status", "set_check_at_launch", "check_update", "install_update"]),
    ))
    .expect("failed to run the Tauri build script");
}
