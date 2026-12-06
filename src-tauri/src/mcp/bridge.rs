//! `<app> --mcp`: the stdio MCP server an AI client launches (k-0759).
//!
//! It answers `initialize` and `ping` itself, so a client always starts it cleanly, and passes
//! `tools/list` and `tools/call` to the open app over the local channel. While the app is
//! closed (or its switch is off) `tools/list` reads the list the app last wrote and every
//! `tools/call` says to open the app — the client never hangs and never sees a crash. Nothing
//! but MCP messages is ever written to stdout.

use super::line::{read_line, MAX_LINE};
use super::paths;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::future::Future;
use std::io;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;
use tokio::io::{AsyncRead, AsyncWrite, AsyncWriteExt, BufReader, WriteHalf};
use tokio::sync::Mutex;

/// Newest first. A client asking for one we do not know gets the newest we do; the messages
/// this server uses (tools/list, tools/call, text content, isError) are the same in all four.
pub const PROTOCOL_VERSIONS: [&str; 4] = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

pub const NOT_OPEN: &str = "Econ Studio is not open, or \"Let my AI app use Econ Studio\" is off in its Settings. \
Ask the teacher to open Econ Studio (and a paper), then try again. / Econ Studio 未開啟，或其設定中的「讓我的 AI 應用程式使用 Econ Studio」已關閉。請老師開啟 Econ Studio（及一份試卷）後再試。";

pub const CLOSED: &str = "Econ Studio closed the connection before answering. Ask the teacher to check the app, then try again. \
/ Econ Studio 在回覆前中斷了連線。請老師查看應用程式後再試。";

pub trait Duplex: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Duplex for T {}
pub type BoxDuplex = Box<dyn Duplex>;
pub type ConnectFuture = Pin<Box<dyn Future<Output = io::Result<BoxDuplex>> + Send>>;
pub type Connect = Arc<dyn Fn() -> ConnectFuture + Send + Sync>;
type Out = Arc<Mutex<Pin<Box<dyn AsyncWrite + Send>>>>;

struct Link {
  writer: WriteHalf<BoxDuplex>,
  alive: Arc<AtomicBool>,
}

pub struct Bridge {
  dir: Option<PathBuf>,
  connect: Connect,
  out: Out,
  link: Mutex<Option<Link>>,
  /// Requests sent to the app and not yet answered: id (as JSON text) → method.
  pending: Arc<StdMutex<HashMap<String, String>>>,
  client: StdMutex<Value>,
  /// A tools/list was answered from the file: say the list may have changed once linked.
  listed_from_file: AtomicBool,
}

fn reply(id: &Value, result: Value) -> Value {
  json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn error(id: &Value, code: i64, message: &str) -> Value {
  json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

pub fn tool_error(text: &str) -> Value {
  json!({ "content": [{ "type": "text", "text": text }], "isError": true })
}

/// The list the app last wrote (`tools.json`, a JSON array), or none.
pub fn tools_from_file(dir: Option<&std::path::Path>) -> Value {
  let tools = dir
    .and_then(|d| std::fs::read_to_string(paths::tools_path(d)).ok())
    .and_then(|text| serde_json::from_str::<Value>(&text).ok())
    .filter(Value::is_array)
    .unwrap_or_else(|| json!([]));
  json!({ "tools": tools })
}

fn initialize_result(params: &Value) -> Value {
  let asked = params.get("protocolVersion").and_then(Value::as_str).unwrap_or("");
  let version = PROTOCOL_VERSIONS.iter().find(|v| **v == asked).copied().unwrap_or(PROTOCOL_VERSIONS[0]);
  json!({
    "protocolVersion": version,
    "capabilities": { "tools": { "listChanged": true } },
    "serverInfo": { "name": "econ-studio", "title": "Econ Studio", "version": env!("CARGO_PKG_VERSION") },
    "instructions": "Econ Studio is the teacher's HKDSE Economics worksheet editor. These tools read and change \
the paper open in it right now. Every change appears in the editor at once and the teacher can undo it with Cmd/Ctrl+Z. \
Start with get_paper."
  })
}

async fn write_out(out: &Out, line: &str) {
  let mut w = out.lock().await;
  let _ = w.write_all(line.as_bytes()).await;
  let _ = w.write_all(b"\n").await;
  let _ = w.flush().await;
}

impl Bridge {
  pub fn new(dir: Option<PathBuf>, connect: Connect, out: Pin<Box<dyn AsyncWrite + Send>>) -> Arc<Self> {
    Arc::new(Bridge {
      dir,
      connect,
      out: Arc::new(Mutex::new(out)),
      link: Mutex::new(None),
      pending: Arc::new(StdMutex::new(HashMap::new())),
      client: StdMutex::new(Value::Null),
      listed_from_file: AtomicBool::new(false),
    })
  }

  async fn send(&self, value: &Value) {
    write_out(&self.out, &value.to_string()).await;
  }

  /// Serve until the client closes stdin.
  pub async fn serve<R: AsyncRead + Unpin>(self: &Arc<Self>, input: R) -> io::Result<()> {
    let mut reader = BufReader::new(input);
    loop {
      let line = match read_line(&mut reader, MAX_LINE).await {
        Ok(Some(line)) => line,
        Ok(None) => return Ok(()),
        Err(e) if e.kind() == io::ErrorKind::InvalidData => {
          self.send(&error(&Value::Null, -32700, "Parse error")).await;
          continue;
        }
        Err(e) => return Err(e),
      };
      if line.trim().is_empty() {
        continue;
      }
      self.handle(&line).await;
    }
  }

  async fn handle(self: &Arc<Self>, line: &str) {
    let msg: Value = match serde_json::from_str(line) {
      Ok(v) => v,
      Err(_) => return self.send(&error(&Value::Null, -32700, "Parse error")).await,
    };
    if !msg.is_object() {
      return self.send(&error(&Value::Null, -32600, "Invalid Request")).await;
    }
    let id = msg.get("id").cloned();
    let method = msg.get("method").and_then(Value::as_str).map(str::to_owned);
    let Some(method) = method else {
      // A response to a request we never sent; the app may have sent it.
      self.forward_if_linked(line).await;
      return;
    };
    let Some(id) = id else {
      // Notifications: initialized, cancelled, roots changed … the app may care.
      self.forward_if_linked(line).await;
      return;
    };
    match method.as_str() {
      "initialize" => {
        let params = msg.get("params").cloned().unwrap_or(Value::Null);
        *self.client.lock().unwrap() = params.get("clientInfo").cloned().unwrap_or(Value::Null);
        self.send(&reply(&id, initialize_result(&params))).await;
      }
      "ping" => self.send(&reply(&id, json!({}))).await,
      "tools/list" | "tools/call" => {
        if !self.forward_request(&id, &method, line).await {
          self.answer_locally(&id, &method, NOT_OPEN).await;
        }
      }
      _ => self.send(&error(&id, -32601, "Method not found")).await,
    }
  }

  async fn answer_locally(&self, id: &Value, method: &str, why: &str) {
    if method == "tools/list" {
      self.listed_from_file.store(true, Ordering::SeqCst);
      self.send(&reply(id, tools_from_file(self.dir.as_deref()))).await;
    } else {
      self.send(&reply(id, tool_error(why))).await;
    }
  }

  async fn forward_if_linked(&self, line: &str) {
    let mut link = self.link.lock().await;
    if let Some(l) = link.as_mut() {
      if l.alive.load(Ordering::SeqCst) {
        let ok = l.writer.write_all(format!("{line}\n").as_bytes()).await.is_ok() && l.writer.flush().await.is_ok();
        if !ok {
          l.alive.store(false, Ordering::SeqCst);
        }
      }
    }
  }

  /// Sent to the app (connecting first if need be): true. No app: false, nothing pending.
  async fn forward_request(self: &Arc<Self>, id: &Value, method: &str, line: &str) -> bool {
    let key = id.to_string();
    let mut link = self.link.lock().await;
    let linked = matches!(link.as_ref(), Some(l) if l.alive.load(Ordering::SeqCst));
    if !linked {
      *link = None;
      match self.open_link().await {
        Some(l) => *link = Some(l),
        None => return false,
      }
    }
    let l = link.as_mut().expect("linked");
    self.pending.lock().unwrap().insert(key.clone(), method.to_owned());
    let ok = l.writer.write_all(format!("{line}\n").as_bytes()).await.is_ok() && l.writer.flush().await.is_ok();
    if !ok {
      l.alive.store(false, Ordering::SeqCst);
    }
    // The link died (here or in its reader) before the app could answer this one.
    if !l.alive.load(Ordering::SeqCst) && self.pending.lock().unwrap().remove(&key).is_some() {
      drop(link);
      self.answer_locally(id, method, CLOSED).await;
    }
    true
  }

  /// Connect, prove the token, start the reader. None when the app is not there.
  async fn open_link(self: &Arc<Self>) -> Option<Link> {
    let dir = self.dir.as_deref()?;
    let token = std::fs::read_to_string(paths::token_path(dir)).ok()?;
    let token = token.trim();
    if token.is_empty() {
      return None;
    }
    let stream = tokio::time::timeout(Duration::from_secs(3), (self.connect)()).await.ok()?.ok()?;
    let (read_half, mut writer) = tokio::io::split(stream);
    let client = self.client.lock().unwrap().clone();
    let hello = json!({ "hello": 1, "token": token, "client": client });
    writer.write_all(format!("{hello}\n").as_bytes()).await.ok()?;
    writer.flush().await.ok()?;
    let mut reader = BufReader::new(read_half);
    let answer = tokio::time::timeout(Duration::from_secs(5), read_line(&mut reader, 64 * 1024)).await.ok()?.ok()??;
    let answer: Value = serde_json::from_str(&answer).ok()?;
    if answer.get("ok") != Some(&Value::Bool(true)) {
      return None;
    }
    let alive = Arc::new(AtomicBool::new(true));
    self.spawn_reader(reader, alive.clone());
    if self.listed_from_file.swap(false, Ordering::SeqCst) {
      self.send(&json!({ "jsonrpc": "2.0", "method": "notifications/tools/list_changed" })).await;
    }
    Some(Link { writer, alive })
  }

  fn spawn_reader(self: &Arc<Self>, mut reader: BufReader<tokio::io::ReadHalf<BoxDuplex>>, alive: Arc<AtomicBool>) {
    let me = self.clone();
    tokio::spawn(async move {
      while let Ok(Some(line)) = read_line(&mut reader, MAX_LINE).await {
        let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
        if !msg.is_object() {
          continue;
        }
        if msg.get("method").is_none() {
          if let Some(id) = msg.get("id") {
            me.pending.lock().unwrap().remove(&id.to_string());
          }
        }
        write_out(&me.out, &line).await;
      }
      alive.store(false, Ordering::SeqCst);
      let unanswered: Vec<(String, String)> = me.pending.lock().unwrap().drain().collect();
      for (id, method) in unanswered {
        let id: Value = serde_json::from_str(&id).unwrap_or(Value::Null);
        me.answer_locally(&id, &method, CLOSED).await;
      }
    });
  }
}

#[cfg(unix)]
pub fn system_connect(dir: Option<PathBuf>) -> Connect {
  Arc::new(move || {
    let dir = dir.clone();
    Box::pin(async move {
      let dir = dir.ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no folder"))?;
      let stream = tokio::net::UnixStream::connect(paths::socket_path(&dir)).await?;
      Ok(Box::new(stream) as BoxDuplex)
    })
  })
}

#[cfg(windows)]
pub fn system_connect(_dir: Option<PathBuf>) -> Connect {
  use tokio::net::windows::named_pipe::ClientOptions;
  const ERROR_PIPE_BUSY: i32 = 231;
  Arc::new(move || {
    Box::pin(async move {
      let name = paths::pipe_name();
      let mut tries = 0;
      loop {
        match ClientOptions::new().open(&name) {
          Ok(client) => return Ok(Box::new(client) as BoxDuplex),
          Err(e) if e.raw_os_error() == Some(ERROR_PIPE_BUSY) && tries < 20 => {
            tries += 1;
            tokio::time::sleep(Duration::from_millis(50)).await;
          }
          Err(e) => return Err(e),
        }
      }
    })
  })
}

/// The `--mcp` entry point (`main.rs`). Returns the process exit code.
pub fn main() -> i32 {
  let runtime = match tokio::runtime::Builder::new_current_thread().enable_all().build() {
    Ok(rt) => rt,
    Err(e) => {
      eprintln!("econ-studio --mcp: {e}");
      return 1;
    }
  };
  let dir = paths::default_dir();
  let code = runtime.block_on(async move {
    let bridge = Bridge::new(dir.clone(), system_connect(dir), Box::pin(tokio::io::stdout()));
    match bridge.serve(tokio::io::stdin()).await {
      Ok(()) => 0,
      Err(e) => {
        eprintln!("econ-studio --mcp: {e}");
        1
      }
    }
  });
  runtime.shutdown_timeout(Duration::from_millis(200));
  code
}
