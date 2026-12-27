#[cfg(any(target_os = "macos", test))]
pub mod bundle_rename;
pub mod close_guard;
pub mod cloud;
pub mod library;
pub mod mcp;
pub mod news_link;
pub mod ocr;
pub mod pdf;
pub mod secrets;
// The esv1 format of Encrypted cloud (k-0814).
pub mod vault;
// Its commands (k-0857): the vault key stays in Rust; the page moves sealed bytes and ids.
pub mod vault_app;
pub mod vault_keychain;

/// The window stays on the app: a link or file dropped on it must not replace the editor with a web
/// page. Links the app opens go to the browser through the opener, never through here.
fn may_navigate(url: &tauri::Url) -> bool {
  match url.scheme() {
    "tauri" | "about" | "blob" => true,
    "http" | "https" => match url.host_str() {
      // Windows serves the app from here.
      Some("tauri.localhost") => true,
      Some("localhost" | "127.0.0.1") => cfg!(debug_assertions),
      _ => false,
    },
    _ => false,
  }
}

/// A second start on Windows hands over to the running copy: two copies would each save their own
/// version of the same paper.
#[cfg(any(windows, test))]
fn show_running_copy<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
  use tauri::Manager;
  if let Some(window) = app.get_webview_window("main") {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
  }
}

/// macOS can end the page's own process (memory pressure), which leaves a white window: load it again.
#[cfg(any(target_os = "macos", test))]
fn load_page_again<R: tauri::Runtime>(webview: &tauri::Webview<R>) {
  let _ = webview.reload();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // Before any window: may rename `Econ Worksheet.app`, relaunch and exit.
  #[cfg(target_os = "macos")]
  bundle_rename::rename_legacy_bundle();

  let builder = tauri::Builder::default();
  // First of the plugins: a second copy must leave before anything else starts.
  #[cfg(windows)]
  let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_running_copy(app)));
  #[cfg(target_os = "macos")]
  let builder = builder.on_web_content_process_terminate(load_page_again);

  let builder = builder
    .invoke_handler(tauri::generate_handler![
      close_guard::close_guard_set,
      close_guard::close_guard_ack,
      close_guard::close_guard_answer,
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
      news_link::news_read_link,
      mcp::commands::mcp_start,
      mcp::commands::mcp_reply,
      mcp::commands::mcp_stop,
      mcp::commands::mcp_switch,
      mcp::commands::mcp_clients,
      mcp::commands::mcp_connect,
      mcp::commands::mcp_disconnect,
      vault_app::vault_status,
      vault_app::vault_create,
      vault_app::vault_unlock_proof,
      vault_app::vault_unlock,
      vault_app::vault_new_device,
      vault_app::vault_keep,
      vault_app::vault_forget,
      vault_app::vault_object_id,
      vault_app::vault_index_object_id,
      vault_app::vault_seal_paper,
      vault_app::vault_open_paper,
      vault_app::vault_accept_index,
      vault_app::vault_seal_next_index,
      vault_app::vault_read_index,
      vault_app::vault_seal_republish,
      vault_app::vault_request_proof,
      vault_app::vault_code_unlock_proof,
      vault_app::vault_unlock_by_code,
      vault_app::vault_open_device_names,
      vault_app::vault_adopt_records,
      vault_app::vault_check_password,
      vault_app::vault_reseal_records,
      vault_app::vault_new_password_wrap,
      vault_app::vault_adopt_password_wrap,
      vault_app::vault_new_backup_code,
      vault_app::vault_begin_rekey,
      vault_app::vault_rekey_seal_paper,
      vault_app::vault_rekey_device_names,
      vault_app::vault_rekey_seal_index,
      vault_app::vault_commit_rekey,
      vault_app::vault_cancel_rekey,
      vault_app::vault_pair_begin,
      vault_app::vault_pair_reveal,
      vault_app::vault_pair_check_code,
      vault_app::vault_pair_finish,
      vault_app::vault_pair_answer,
      vault_app::vault_pair_open_reveal,
      vault_app::vault_pair_approve,
      vault_app::vault_pair_cancel
    ])
    .manage(close_guard::CloseGuard::default())
    .manage(library::LibraryState::default())
    .manage(ocr::OcrState::default())
    .manage(mcp::commands::McpState::default())
    .manage(vault_app::VaultApp::default())
    .plugin(
      tauri::plugin::Builder::<tauri::Wry>::new("stay-on-the-app")
        .on_navigation(|_, url| may_navigate(url))
        .build(),
    )
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_opener::init())
    .plugin(tauri_plugin_process::init())
    // Save before closing (k-0831): unsaved edits hold the close until the page's dialog answers.
    .on_window_event(|window, event| {
      if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        use tauri::Manager;
        if !close_guard::handle_request(window.app_handle(), "window") {
          api.prevent_close();
        }
      }
    })
    .on_menu_event(|app, event| {
      if event.id() == close_guard::QUIT_ID && close_guard::handle_request(app, "quit") {
        app.exit(0);
      }
    })
    .setup(|app| {
      // The AI app's bridge starts Econ Studio only when no copy holds this (k-0759 follow-up).
      use tauri::Manager;
      app.state::<mcp::commands::McpState>().hold_presence();

      // Keys an earlier build saved where a roaming profile carries them (k-1132).
      #[cfg(windows)]
      secrets::keep_on_this_computer();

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
    });
  // macOS: Tauri's default menu, its Quit swapped for one that asks first (close_guard).
  #[cfg(target_os = "macos")]
  let builder = builder.menu(close_guard::app_menu);
  builder
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_window_stays_on_the_app() {
    let may = |url: &str| may_navigate(&url.parse().unwrap());
    for url in ["tauri://localhost/", "http://tauri.localhost/", "https://tauri.localhost/x", "about:blank"] {
      assert!(may(url), "{url}");
    }
    for url in [
      "https://example.com/", "http://tauri.localhost.example.com/", "file:///etc/passwd", "data:text/html,x",
      "https://user@example.com/tauri.localhost",
    ] {
      assert!(!may(url), "{url}");
    }
  }

  // Compiled here so Linux CI type-checks what only macOS and Windows call.
  #[test]
  fn the_window_helpers_compile() {
    let _: fn(&tauri::AppHandle) = show_running_copy;
    let _: fn(&tauri::Webview) = load_page_again;
  }
}
