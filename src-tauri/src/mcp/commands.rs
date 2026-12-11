//! The window's handle on the relay: start (the Settings switch on), reply, stop (switch off
//! or Disconnect). Each client line reaches the page as an `mcp-call` event; the page answers
//! with `mcp_reply`. `mcp-clients` says who is connected, for the chip.

use super::connect::{self, Client, Env, Refusal, State as ClientState, Status};
use super::paths;
use super::presence;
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
  /// The presence lock (`presence::hold`), held for the app's whole run once taken.
  presence: std::sync::Mutex<Option<std::fs::File>>,
}

impl McpState {
  /// Take the presence lock if this copy does not hold it yet (at launch, and at each start,
  /// since the folder may only exist from the first start on).
  pub fn hold_presence(&self) {
    let mut held = self.presence.lock().unwrap();
    if held.is_none() {
      *held = paths::default_dir().and_then(|dir| presence::hold(&dir));
    }
  }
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
  // The switch is on, kept on disk before anything can fail (u-fs32): a relay that cannot start
  // leaves it on, with the reason shown, and `mcp_switch` reads it back at the next launch.
  // From now on an AI app's call may start Econ Studio when it is closed.
  presence::allow_launch(&dir, true).map_err(|e| e.to_string())?;
  let mut slot = state.relay.lock().await;
  if slot.is_none() {
    *slot = Some(Relay::start(dir.clone(), Arc::new(Emit(app))).await?);
  }
  state.hold_presence();
  let clients = slot.as_ref().map(Relay::clients).unwrap_or_default();
  Ok(Started { binary: binary_path()?, clients })
}

#[tauri::command]
pub async fn mcp_reply(state: State<'_, McpState>, conn: u64, message: String) -> Result<bool, String> {
  Ok(state.relay.lock().await.as_ref().is_some_and(|r| r.reply(conn, message)))
}

/// The Settings switch as last kept on disk (the launch marker `mcp_start` writes and a switch-off
/// `mcp_stop` removes). The page's own copy lives in the webview's localStorage, which WKWebView
/// can lose when the app quits soon after a change, and which a dev window keeps apart from the
/// installed app; this file is written at once, in the one folder every copy shares (u-fs32).
#[tauri::command]
pub async fn mcp_switch() -> Result<bool, String> {
  Ok(paths::default_dir().is_some_and(|dir| presence::launch_allowed(&dir)))
}

/// Close every connection and forget the token. Idempotent. `switch_off`: the teacher turned
/// the switch off (or Disconnect), so the AI app may no longer start Econ Studio either.
#[tauri::command]
pub async fn mcp_stop(state: State<'_, McpState>, switch_off: Option<bool>) -> Result<(), String> {
  if let Some(relay) = state.relay.lock().await.take() {
    relay.stop();
  }
  if switch_off == Some(true) {
    if let Some(dir) = paths::default_dir() {
      presence::allow_launch(&dir, false).map_err(|e| e.to_string())?;
    }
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
