//! The window's handle on the relay: start (the Settings switch on), reply, stop (switch off
//! or Disconnect). Each client line reaches the page as an `mcp-call` event; the page answers
//! with `mcp_reply`. `mcp-clients` says who is connected, for the chip.

use super::connect::{self, Client, Env, Refusal, State as ClientState, Status};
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

fn located(client: &str) -> Result<(Client, connect::Location), Refusal> {
  let client = Client::parse(client).ok_or(Refusal::Io { message: "unknown app".into() })?;
  let loc = connect::location(client, &Env::from_process()).ok_or(Refusal::NotInstalled)?;
  Ok((client, loc))
}

fn status_of(client: Client, loc: &connect::Location, state: ClientState) -> Status {
  Status { client, file: loc.file.to_string_lossy().into_owned(), state }
}

fn binary_or_refusal() -> Result<String, Refusal> {
  binary_path().map_err(|message| Refusal::Io { message })
}

/// Each AI app's config file and what our entry in it says (Settings → Your AI app).
#[tauri::command]
pub async fn mcp_clients() -> Result<Vec<Status>, Refusal> {
  let binary = binary_or_refusal()?;
  let env = Env::from_process();
  Ok(
    Client::ALL
      .iter()
      .filter_map(|&c| connect::location(c, &env).map(|loc| status_of(c, &loc, connect::status(c, &loc, &binary))))
      .collect(),
  )
}

/// One click: write our entry into the app's config (backup first). Never any other file.
#[tauri::command]
pub async fn mcp_connect(client: String) -> Result<Status, Refusal> {
  let (client, loc) = located(&client)?;
  let state = connect::connect(client, &loc, &binary_or_refusal()?)?;
  Ok(status_of(client, &loc, state))
}

#[tauri::command]
pub async fn mcp_disconnect(client: String) -> Result<Status, Refusal> {
  let (client, loc) = located(&client)?;
  let state = connect::disconnect(client, &loc, &binary_or_refusal()?)?;
  Ok(status_of(client, &loc, state))
}
