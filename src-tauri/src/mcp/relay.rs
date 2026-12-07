//! The app's end of the local channel (k-0759). Started by the Settings switch, stopped by it
//! (or by Disconnect), never at launch on its own.
//!
//! A connection must open with `{"hello":1,"token":…}` matching the token this start wrote
//! (0600, in a 0700 folder); anything else is answered `{"ok":false}` and dropped. After that
//! every line goes to [`RelayEvents::message`] and replies come back through [`Relay::reply`].
//! Stopping removes the socket and the token, so the next start has a new one.

use super::line::{read_line, MAX_LINE};
use super::paths;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::mpsc;
use tokio::task::AbortHandle;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct ClientInfo {
  pub conn: u64,
  /// From the client's `initialize` (e.g. "claude-ai", "codex-mcp-client"); may be empty.
  pub name: String,
  pub version: String,
}

pub trait RelayEvents: Send + Sync + 'static {
  /// One line from a connected client.
  fn message(&self, conn: u64, line: String);
  /// The connected clients changed.
  fn clients(&self, clients: Vec<ClientInfo>);
}

struct Conn {
  tx: mpsc::UnboundedSender<String>,
  info: ClientInfo,
}

struct Inner {
  dir: PathBuf,
  token: String,
  events: Arc<dyn RelayEvents>,
  conns: StdMutex<HashMap<u64, Conn>>,
  tasks: StdMutex<Vec<AbortHandle>>,
  next: AtomicU64,
  stopped: AtomicBool,
}

#[derive(Clone)]
pub struct Relay {
  inner: Arc<Inner>,
}

fn same(a: &[u8], b: &[u8]) -> bool {
  a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn new_token() -> Result<String, String> {
  let mut bytes = [0u8; 32];
  getrandom::fill(&mut bytes).map_err(|e| e.to_string())?;
  Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

fn clip(text: Option<&str>) -> String {
  text.unwrap_or("").chars().take(80).collect()
}

#[cfg(unix)]
fn private_dir(dir: &Path) -> std::io::Result<()> {
  use std::os::unix::fs::PermissionsExt;
  std::fs::create_dir_all(dir)?;
  std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))
}

#[cfg(windows)]
fn private_dir(dir: &Path) -> std::io::Result<()> {
  // Under %APPDATA%: the user profile's ACL already keeps other users out.
  std::fs::create_dir_all(dir)
}

/// Written whole or not at all, readable by this user only.
fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
  let tmp = path.with_extension("tmp");
  {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
      use std::os::unix::fs::OpenOptionsExt;
      options.mode(0o600);
    }
    let mut file = options.open(&tmp)?;
    std::io::Write::write_all(&mut file, text.as_bytes())?;
    file.sync_all()?;
  }
  std::fs::rename(&tmp, path)
}

/// The tool list the bridge shows while the app is closed. A JSON array, at most 1 MB.
pub fn write_tools(dir: &Path, tools: &str) -> Result<(), String> {
  if tools.len() > 1024 * 1024 {
    return Err("tool list too large".into());
  }
  match serde_json::from_str::<Value>(tools) {
    Ok(Value::Array(_)) => {}
    _ => return Err("tool list is not a JSON array".into()),
  }
  private_dir(dir).map_err(|e| e.to_string())?;
  write_private(&paths::tools_path(dir), tools).map_err(|e| e.to_string())
}

impl Relay {
  /// Listen in `dir` (the socket; on Windows the per-user pipe) with a new token.
  pub async fn start(dir: PathBuf, events: Arc<dyn RelayEvents>) -> Result<Relay, String> {
    private_dir(&dir).map_err(|e| e.to_string())?;
    let token = new_token()?;
    let inner = Arc::new(Inner {
      dir: dir.clone(),
      token,
      events,
      conns: StdMutex::new(HashMap::new()),
      tasks: StdMutex::new(Vec::new()),
      next: AtomicU64::new(1),
      stopped: AtomicBool::new(false),
    });
    let accept = listen(inner.clone()).await?;
    write_private(&paths::token_path(&dir), &inner.token).map_err(|e| e.to_string())?;
    inner.tasks.lock().unwrap().push(accept);
    Ok(Relay { inner })
  }

  pub fn dir(&self) -> &Path {
    &self.inner.dir
  }

  /// Send one line to a client. False when it has gone.
  pub fn reply(&self, conn: u64, line: String) -> bool {
    if self.inner.stopped.load(Ordering::SeqCst) {
      return false;
    }
    match self.inner.conns.lock().unwrap().get(&conn) {
      Some(c) => c.tx.send(line).is_ok(),
      None => false,
    }
  }

  pub fn clients(&self) -> Vec<ClientInfo> {
    clients_of(&self.inner)
  }

  /// Close every connection, stop listening, remove the socket and the token.
  pub fn stop(&self) {
    if self.inner.stopped.swap(true, Ordering::SeqCst) {
      return;
    }
    for task in self.inner.tasks.lock().unwrap().drain(..) {
      task.abort();
    }
    self.inner.conns.lock().unwrap().clear();
    let _ = std::fs::remove_file(paths::token_path(&self.inner.dir));
    #[cfg(unix)]
    let _ = std::fs::remove_file(paths::socket_path(&self.inner.dir));
    self.inner.events.clients(Vec::new());
  }
}

fn clients_of(inner: &Inner) -> Vec<ClientInfo> {
  let mut list: Vec<ClientInfo> = inner.conns.lock().unwrap().values().map(|c| c.info.clone()).collect();
  list.sort_by_key(|c| c.conn);
  list
}

#[cfg(unix)]
async fn listen(inner: Arc<Inner>) -> Result<AbortHandle, String> {
  use std::os::unix::fs::PermissionsExt;
  let path = paths::socket_path(&inner.dir);
  if path.as_os_str().len() > paths::SOCKET_PATH_MAX {
    return Err(format!("socket path too long: {}", path.display()));
  }
  if path.exists() {
    // Another window of the app already listening keeps it; a stale file goes.
    if std::os::unix::net::UnixStream::connect(&path).is_ok() {
      return Err("already-running".into());
    }
    std::fs::remove_file(&path).map_err(|e| e.to_string())?;
  }
  let listener = tokio::net::UnixListener::bind(&path).map_err(|e| e.to_string())?;
  std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).map_err(|e| e.to_string())?;
  let task = tokio::spawn(async move {
    while let Ok((stream, _)) = listener.accept().await {
      if inner.stopped.load(Ordering::SeqCst) {
        break;
      }
      accept(inner.clone(), stream);
    }
  });
  Ok(task.abort_handle())
}

#[cfg(windows)]
async fn listen(inner: Arc<Inner>) -> Result<AbortHandle, String> {
  use tokio::net::windows::named_pipe::ServerOptions;
  let name = paths::pipe_name();
  // first_pipe_instance: fails if anyone (another window, or a squatter) owns the name.
  let first = ServerOptions::new()
    .first_pipe_instance(true)
    .reject_remote_clients(true)
    .create(&name)
    .map_err(|e| if e.kind() == std::io::ErrorKind::PermissionDenied { "already-running".to_string() } else { e.to_string() })?;
  let task = tokio::spawn(async move {
    let mut server = first;
    loop {
      if server.connect().await.is_err() || inner.stopped.load(Ordering::SeqCst) {
        break;
      }
      let connected = server;
      server = match ServerOptions::new().reject_remote_clients(true).create(&name) {
        Ok(s) => s,
        Err(_) => break,
      };
      accept(inner.clone(), connected);
    }
  });
  Ok(task.abort_handle())
}

fn accept<S: AsyncRead + AsyncWrite + Unpin + Send + 'static>(inner: Arc<Inner>, stream: S) {
  let task = tokio::spawn(connection(inner.clone(), stream));
  inner.tasks.lock().unwrap().push(task.abort_handle());
}

async fn connection<S: AsyncRead + AsyncWrite + Unpin + Send + 'static>(inner: Arc<Inner>, stream: S) {
  let (read_half, mut write_half) = tokio::io::split(stream);
  let mut reader = BufReader::new(read_half);
  let hello = match tokio::time::timeout(Duration::from_secs(5), read_line(&mut reader, 64 * 1024)).await {
    Ok(Ok(Some(line))) => serde_json::from_str::<Value>(&line).ok(),
    _ => None,
  };
  let token_ok = hello
    .as_ref()
    .filter(|h| h.get("hello") == Some(&json!(1)))
    .and_then(|h| h.get("token").and_then(Value::as_str))
    .is_some_and(|t| same(t.as_bytes(), inner.token.as_bytes()));
  if !token_ok || inner.stopped.load(Ordering::SeqCst) {
    let _ = write_half.write_all(b"{\"ok\":false}\n").await;
    let _ = write_half.flush().await;
    return;
  }
  let hello = hello.unwrap_or(Value::Null);
  let client = hello.get("client").cloned().unwrap_or(Value::Null);
  let conn = inner.next.fetch_add(1, Ordering::SeqCst);
  let info = ClientInfo {
    conn,
    name: clip(client.get("name").and_then(Value::as_str)),
    version: clip(client.get("version").and_then(Value::as_str)),
  };
  let (tx, mut rx) = mpsc::unbounded_channel::<String>();
  let writer = tokio::spawn(async move {
    while let Some(line) = rx.recv().await {
      let ok = write_half.write_all(line.as_bytes()).await.is_ok()
        && write_half.write_all(b"\n").await.is_ok()
        && write_half.flush().await.is_ok();
      if !ok {
        break;
      }
    }
  });
  inner.tasks.lock().unwrap().push(writer.abort_handle());
  let _ = tx.send("{\"ok\":true}".to_string());
  inner.conns.lock().unwrap().insert(conn, Conn { tx, info });
  inner.events.clients(clients_of(&inner));
  while let Ok(Some(line)) = read_line(&mut reader, MAX_LINE).await {
    if inner.stopped.load(Ordering::SeqCst) {
      break;
    }
    inner.events.message(conn, line);
  }
  let gone = inner.conns.lock().unwrap().remove(&conn).is_some();
  if gone && !inner.stopped.load(Ordering::SeqCst) {
    inner.events.clients(clients_of(&inner));
  }
}

#[cfg(all(test, unix))]
mod tests {
  use super::super::bridge::{system_connect, Bridge, CLOSED, NOT_OPEN};
  use super::*;
  use std::os::unix::fs::PermissionsExt;
  use std::sync::OnceLock;
  use tokio::io::{AsyncBufReadExt, DuplexStream};

  /// Stands in for the window: answers every request with what it was asked.
  struct Echo {
    relay: OnceLock<Relay>,
    seen: StdMutex<Vec<ClientInfo>>,
    silent: bool,
  }

  impl RelayEvents for Echo {
    fn message(&self, conn: u64, line: String) {
      let msg: Value = serde_json::from_str(&line).unwrap();
      if self.silent {
        return;
      }
      let Some(id) = msg.get("id") else { return };
      let result = match msg["method"].as_str() {
        Some("tools/list") => json!({ "tools": [{ "name": "get_paper", "inputSchema": { "type": "object" } }] }),
        _ => json!({ "content": [{ "type": "text", "text": format!("echo {}", msg["params"]["name"]) }] }),
      };
      let reply = json!({ "jsonrpc": "2.0", "id": id, "result": result });
      self.relay.get().unwrap().reply(conn, reply.to_string());
    }
    fn clients(&self, clients: Vec<ClientInfo>) {
      *self.seen.lock().unwrap() = clients;
    }
  }

  fn rt() -> tokio::runtime::Runtime {
    tokio::runtime::Builder::new_multi_thread().worker_threads(2).enable_all().build().unwrap()
  }

  async fn start(dir: &Path, silent: bool) -> (Relay, Arc<Echo>) {
    let echo = Arc::new(Echo { relay: OnceLock::new(), seen: StdMutex::new(Vec::new()), silent });
    let relay = Relay::start(dir.to_path_buf(), echo.clone()).await.unwrap();
    echo.relay.set(relay.clone()).ok();
    (relay, echo)
  }

  /// A bridge on in-memory stdin/stdout; returns (to its stdin, lines from its stdout).
  fn bridge(dir: &Path) -> (DuplexStream, tokio::io::Lines<BufReader<DuplexStream>>) {
    let (client_in, bridge_in) = tokio::io::duplex(1 << 20);
    let (bridge_out, client_out) = tokio::io::duplex(1 << 20);
    let b = Bridge::new(Some(dir.to_path_buf()), system_connect(Some(dir.to_path_buf())), Box::pin(bridge_out));
    tokio::spawn(async move { b.serve(bridge_in).await });
    (client_in, BufReader::new(client_out).lines())
  }

  async fn send(w: &mut DuplexStream, v: Value) {
    w.write_all(format!("{v}\n").as_bytes()).await.unwrap();
  }

  async fn next(r: &mut tokio::io::Lines<BufReader<DuplexStream>>) -> Value {
    let line = tokio::time::timeout(Duration::from_secs(10), r.next_line()).await.expect("reply in time").unwrap().unwrap();
    serde_json::from_str(&line).unwrap()
  }

  fn init() -> Value {
    json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize",
      "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test-client", "version": "9" } } })
  }

  fn call(id: u64) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "method": "tools/call", "params": { "name": "get_paper", "arguments": {} } })
  }

  #[test]
  fn a_call_reaches_the_app_and_comes_back() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let (relay, echo) = start(dir.path(), false).await;
      let (mut w, mut r) = bridge(dir.path());
      send(&mut w, init()).await;
      let hello = next(&mut r).await;
      assert_eq!(hello["result"]["protocolVersion"], "2025-06-18");
      assert_eq!(hello["result"]["serverInfo"]["name"], "econ-studio");
      send(&mut w, json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
      send(&mut w, json!({ "jsonrpc": "2.0", "id": "a", "method": "tools/list" })).await;
      let list = next(&mut r).await;
      assert_eq!(list["id"], "a");
      assert_eq!(list["result"]["tools"][0]["name"], "get_paper");
      send(&mut w, call(2)).await;
      let answer = next(&mut r).await;
      assert_eq!(answer["id"], 2);
      assert_eq!(answer["result"]["content"][0]["text"], "echo \"get_paper\"");
      let seen = echo.seen.lock().unwrap().clone();
      assert_eq!(seen.len(), 1);
      assert_eq!(seen[0].name, "test-client");
      assert_eq!(relay.clients().len(), 1);
      relay.stop();
    });
  }

  #[test]
  fn no_app_means_a_clear_tool_error_and_the_saved_list() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      write_tools(dir.path(), r#"[{"name":"get_paper","inputSchema":{"type":"object"}}]"#).unwrap();
      let (mut w, mut r) = bridge(dir.path());
      send(&mut w, init()).await;
      next(&mut r).await;
      send(&mut w, json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/list" })).await;
      assert_eq!(next(&mut r).await["result"]["tools"][0]["name"], "get_paper");
      send(&mut w, call(6)).await;
      let answer = next(&mut r).await;
      assert_eq!(answer["result"]["isError"], true);
      assert_eq!(answer["result"]["content"][0]["text"], NOT_OPEN);
      // The app opens later: the next call goes through, after a list_changed notice.
      let (relay, _echo) = start(dir.path(), false).await;
      send(&mut w, call(7)).await;
      let notice = next(&mut r).await;
      assert_eq!(notice["method"], "notifications/tools/list_changed");
      assert_eq!(next(&mut r).await["id"], 7);
      relay.stop();
    });
  }

  #[test]
  fn ping_and_unknown_methods_are_answered_without_the_app() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let (mut w, mut r) = bridge(dir.path());
      send(&mut w, json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" })).await;
      assert_eq!(next(&mut r).await["result"], json!({}));
      send(&mut w, json!({ "jsonrpc": "2.0", "id": 2, "method": "resources/list" })).await;
      assert_eq!(next(&mut r).await["error"]["code"], -32601);
      w.write_all(b"not json\n").await.unwrap();
      assert_eq!(next(&mut r).await["error"]["code"], -32700);
    });
  }

  #[test]
  fn a_wrong_token_is_refused() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let (relay, echo) = start(dir.path(), false).await;
      let mut stream = tokio::net::UnixStream::connect(paths::socket_path(dir.path())).await.unwrap();
      stream.write_all(b"{\"hello\":1,\"token\":\"guess\"}\n").await.unwrap();
      let mut reader = BufReader::new(stream);
      let mut line = String::new();
      reader.read_line(&mut line).await.unwrap();
      assert_eq!(line.trim(), "{\"ok\":false}");
      assert!(echo.seen.lock().unwrap().is_empty());
      relay.stop();
    });
  }

  #[test]
  fn the_folder_socket_and_token_are_private_and_stop_removes_them() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let mcp = dir.path().join("mcp");
      let (relay, _echo) = start(&mcp, false).await;
      let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
      assert_eq!(mode(&mcp), 0o700);
      assert_eq!(mode(&paths::socket_path(&mcp)), 0o600);
      assert_eq!(mode(&paths::token_path(&mcp)), 0o600);
      let token = std::fs::read_to_string(paths::token_path(&mcp)).unwrap();
      assert_eq!(token.len(), 64);
      relay.stop();
      assert!(!paths::token_path(&mcp).exists());
      assert!(!paths::socket_path(&mcp).exists());
      // A new start, a new token.
      let (again, _echo) = start(&mcp, false).await;
      assert_ne!(std::fs::read_to_string(paths::token_path(&mcp)).unwrap(), token);
      again.stop();
    });
  }

  #[test]
  fn a_second_window_does_not_take_over() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let (relay, _echo) = start(dir.path(), false).await;
      let echo = Arc::new(Echo { relay: OnceLock::new(), seen: StdMutex::new(Vec::new()), silent: false });
      assert_eq!(Relay::start(dir.path().to_path_buf(), echo).await.err().as_deref(), Some("already-running"));
      relay.stop();
    });
  }

  #[test]
  fn the_app_stopping_mid_call_answers_the_call() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let (relay, _echo) = start(dir.path(), true).await;
      let (mut w, mut r) = bridge(dir.path());
      send(&mut w, init()).await;
      next(&mut r).await;
      send(&mut w, call(3)).await;
      tokio::time::sleep(Duration::from_millis(200)).await;
      relay.stop();
      let answer = next(&mut r).await;
      assert_eq!(answer["id"], 3);
      assert_eq!(answer["result"]["isError"], true);
      assert_eq!(answer["result"]["content"][0]["text"], CLOSED);
    });
  }

  // --- Starting the app for a call (k-0759 follow-up, u-i01z) ---------------------------------

  use super::super::bridge::{Launcher, STARTING};
  use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};

  type Slot = Arc<StdMutex<Option<Relay>>>;

  fn launcher(allowed: bool, running: bool, launches: Arc<AtomicUsize>, start: impl Fn() -> std::io::Result<()> + Send + Sync + 'static) -> Launcher {
    Launcher {
      allowed: Box::new(move || allowed),
      running: Box::new(move || running),
      launch: Box::new(move || {
        launches.fetch_add(1, AtomicOrdering::SeqCst);
        start()
      }),
      after_launch: Duration::from_secs(5),
      while_running: Duration::from_millis(800),
      poll: Duration::from_millis(50),
    }
  }

  fn bridge_with(dir: &Path, launcher: Launcher) -> (DuplexStream, tokio::io::Lines<BufReader<DuplexStream>>) {
    let (client_in, bridge_in) = tokio::io::duplex(1 << 20);
    let (bridge_out, client_out) = tokio::io::duplex(1 << 20);
    let b = Bridge::with_launcher(Some(dir.to_path_buf()), system_connect(Some(dir.to_path_buf())), Box::pin(bridge_out), Some(launcher));
    tokio::spawn(async move { b.serve(bridge_in).await });
    (client_in, BufReader::new(client_out).lines())
  }

  /// The app's window coming up a moment after it is started: its relay starts after `delay`.
  fn app_comes_up(dir: &Path, slot: &Slot, delay: Duration) {
    let (dir, slot) = (dir.to_path_buf(), slot.clone());
    tokio::spawn(async move {
      tokio::time::sleep(delay).await;
      let (relay, echo) = start(&dir, false).await;
      std::mem::forget(echo);
      *slot.lock().unwrap() = Some(relay);
    });
  }

  fn stop(slot: &Slot) {
    if let Some(relay) = slot.lock().unwrap().take() {
      relay.stop();
    }
  }

  #[test]
  fn with_the_switch_on_a_call_starts_the_closed_app_and_goes_through() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let launches = Arc::new(AtomicUsize::new(0));
      let slot: Slot = Arc::default();
      let (d, s) = (dir.path().to_path_buf(), slot.clone());
      let (mut w, mut r) = bridge_with(
        dir.path(),
        launcher(true, false, launches.clone(), move || {
          app_comes_up(&d, &s, Duration::from_millis(300));
          Ok(())
        }),
      );
      send(&mut w, init()).await;
      next(&mut r).await;
      send(&mut w, call(2)).await;
      let answer = next(&mut r).await;
      assert_eq!(answer["id"], 2);
      assert_eq!(answer["result"]["content"][0]["text"], "echo \"get_paper\"");
      assert_eq!(launches.load(AtomicOrdering::SeqCst), 1);
      // Linked now: the next call does not start it again.
      send(&mut w, call(3)).await;
      assert_eq!(next(&mut r).await["id"], 3);
      assert_eq!(launches.load(AtomicOrdering::SeqCst), 1);
      stop(&slot);
    });
  }

  #[test]
  fn with_the_switch_off_the_app_is_never_started() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let launches = Arc::new(AtomicUsize::new(0));
      let (mut w, mut r) = bridge_with(dir.path(), launcher(false, false, launches.clone(), || Ok(())));
      send(&mut w, init()).await;
      next(&mut r).await;
      send(&mut w, call(2)).await;
      let answer = next(&mut r).await;
      assert_eq!(answer["result"]["isError"], true);
      assert_eq!(answer["result"]["content"][0]["text"], NOT_OPEN);
      assert_eq!(launches.load(AtomicOrdering::SeqCst), 0);
    });
  }

  #[test]
  fn listing_tools_never_starts_the_app() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      write_tools(dir.path(), r#"[{"name":"get_paper","inputSchema":{"type":"object"}}]"#).unwrap();
      let launches = Arc::new(AtomicUsize::new(0));
      let (mut w, mut r) = bridge_with(dir.path(), launcher(true, false, launches.clone(), || Ok(())));
      send(&mut w, init()).await;
      next(&mut r).await;
      send(&mut w, json!({ "jsonrpc": "2.0", "id": 5, "method": "tools/list" })).await;
      assert_eq!(next(&mut r).await["result"]["tools"][0]["name"], "get_paper");
      assert_eq!(launches.load(AtomicOrdering::SeqCst), 0);
    });
  }

  #[test]
  fn a_running_app_still_loading_gets_a_moment_never_a_second_window() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let launches = Arc::new(AtomicUsize::new(0));
      let slot: Slot = Arc::default();
      let (mut w, mut r) = bridge_with(dir.path(), launcher(true, true, launches.clone(), || Ok(())));
      send(&mut w, init()).await;
      next(&mut r).await;
      // Not up within the wait: "starting", nothing launched.
      send(&mut w, call(2)).await;
      let answer = next(&mut r).await;
      assert_eq!(answer["result"]["content"][0]["text"], STARTING);
      // Up during the wait: the call goes through.
      app_comes_up(dir.path(), &slot, Duration::from_millis(200));
      send(&mut w, call(3)).await;
      assert_eq!(next(&mut r).await["id"], 3);
      assert_eq!(launches.load(AtomicOrdering::SeqCst), 0);
      stop(&slot);
    });
  }

  #[test]
  fn a_start_that_fails_says_why() {
    rt().block_on(async {
      let dir = tempfile::tempdir().unwrap();
      let launches = Arc::new(AtomicUsize::new(0));
      let (mut w, mut r) = bridge_with(dir.path(), launcher(true, false, launches.clone(), || Err(std::io::Error::other("no such app"))));
      send(&mut w, init()).await;
      next(&mut r).await;
      send(&mut w, call(2)).await;
      let answer = next(&mut r).await;
      assert_eq!(answer["result"]["isError"], true);
      let text = answer["result"]["content"][0]["text"].as_str().unwrap().to_owned();
      assert!(text.contains("could not be started") && text.contains("no such app"), "{text}");
      assert_eq!(launches.load(AtomicOrdering::SeqCst), 1);
    });
  }

  #[test]
  fn the_tool_list_must_be_a_json_array() {
    let dir = tempfile::tempdir().unwrap();
    assert!(write_tools(dir.path(), "{}").is_err());
    assert!(write_tools(dir.path(), "[").is_err());
    assert!(write_tools(dir.path(), "[]").is_ok());
  }
}
