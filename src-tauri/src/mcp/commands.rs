//! The window's handle on the relay: start (the Settings switch on), reply, stop (switch off
//! or Disconnect). Each client line reaches the page as an `mcp-call` event; the page answers
//! with `mcp_reply`. `mcp-clients` says who is connected, for the chip.

use super::paths;
use super::relay::{self, ClientInfo, Relay, RelayEvents};
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Runtime, State};
use tokio::sync::Mutex;

pub const CALL_EVENT: &str = "mcp-call";
pub const CLIENTS_EVENT: &str = "mcp-clients";

#[derive(Default)]
pub struct McpState {
  relay: Mutex<Option<Relay>>,
}

struct Emit<R: Runtime>(AppHandle<R>);

#[derive(Serialize, Clone)]
struct Call {
  conn: u64,
  message: String,
}

impl<R: Runtime> RelayEvents for Emit<R> {
  fn message(&self, conn: u64, line: String) {
    let _ = self.0.emit(CALL_EVENT, Call { conn, message: line });
  }
  fn clients(&self, clients: Vec<ClientInfo>) {
    let _ = self.0.emit(CLIENTS_EVENT, clients);
  }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Started {
  /// This app's executable: what an AI client's config launches with `--mcp`.
  binary: String,
  clients: Vec<ClientInfo>,
}

fn binary_path() -> Result<String, String> {
  let exe = std::env::current_exe().map_err(|e| e.to_string())?;
  exe.to_str().map(str::to_owned).ok_or_else(|| "app path is not UTF-8".to_string())
}

/// Write the tool list and listen. Starting twice keeps the first relay (and its token).
#[tauri::command]
pub async fn mcp_start<R: Runtime>(app: AppHandle<R>, state: State<'_, McpState>, tools: String) -> Result<Started, String> {
  let dir = paths::default_dir().ok_or_else(|| "no data folder".to_string())?;
  relay::write_tools(&dir, &tools)?;
  let mut slot = state.relay.lock().await;
  if slot.is_none() {
    *slot = Some(Relay::start(dir, Arc::new(Emit(app))).await?);
  }
  let clients = slot.as_ref().map(Relay::clients).unwrap_or_default();
  Ok(Started { binary: binary_path()?, clients })
}

#[tauri::command]
pub async fn mcp_reply(state: State<'_, McpState>, conn: u64, message: String) -> Result<bool, String> {
  Ok(state.relay.lock().await.as_ref().is_some_and(|r| r.reply(conn, message)))
}

/// Close every connection and forget the token. Idempotent.
#[tauri::command]
pub async fn mcp_stop(state: State<'_, McpState>) -> Result<(), String> {
  if let Some(relay) = state.relay.lock().await.take() {
    relay.stop();
  }
  Ok(())
}
