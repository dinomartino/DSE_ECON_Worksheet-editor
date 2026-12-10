#[cfg(any(target_os = "macos", test))]
pub mod bundle_rename;
pub mod cloud;
pub mod library;
pub mod mcp;
pub mod ocr;
pub mod pdf;
pub mod secrets;
// The esv1 format of Encrypted cloud (k-0814): no command, nothing calls it yet.
pub mod vault;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // Before any window: may rename `Econ Worksheet.app`, relaunch and exit.
  #[cfg(target_os = "macos")]
  bundle_rename::rename_legacy_bundle();

  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![
      pdf::print_to_pdf,
      secrets::secret_get,
      secrets::secret_set,
      secrets::secret_delete,
      library::library_location,
      library::library_choose,
      library::library_cloud_folders,
      library::library_found,
      library::library_forget,
      library::library_list,
      library::library_read,
      library::library_write,
      library::library_remove,
      library::library_watch,
      library::library_unwatch,
      ocr::ocr_status,
      ocr::ocr_image,
      mcp::commands::mcp_start,
      mcp::commands::mcp_reply,
      mcp::commands::mcp_stop,
      mcp::commands::mcp_switch,
      mcp::commands::mcp_clients,
      mcp::commands::mcp_connect,
      mcp::commands::mcp_disconnect
    ])
    .manage(library::LibraryState::default())
    .manage(ocr::OcrState::default())
    .manage(mcp::commands::McpState::default())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_process::init())
    .setup(|app| {
      // The AI app's bridge starts Econ Studio only when no copy holds this (k-0759 follow-up).
      use tauri::Manager;
      app.state::<mcp::commands::McpState>().hold_presence();

      // Desktop-only: the updater plugin has no mobile implementation.
      #[cfg(desktop)]
      app
        .handle()
        .plugin(tauri_plugin_updater::Builder::new().build())?;

      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
