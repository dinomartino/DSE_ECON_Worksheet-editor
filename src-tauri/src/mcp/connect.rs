//! One-click Connect (k-0759, user's answer u-ql9k: "add config itself"): write or remove
//! the `econ-studio` entry in an AI app's own config file. Only three fixed files, one per
//! app; the page names the app, never a path. The app must already be installed (its own
//! folder exists). Before every write the old file is copied to `<file>.econ-studio.bak`;
//! the write itself is a temp file renamed over the original, with the original's
//! permissions, through a symlink to its target. A file that does not parse is refused and
//! left exactly as it was.

use super::config::{self, Entry, Unparsable};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Client {
  ClaudeDesktop,
  Antigravity,
  Codex,
}

impl Client {
  pub const ALL: [Client; 3] = [Client::ClaudeDesktop, Client::Antigravity, Client::Codex];

  pub fn parse(id: &str) -> Option<Client> {
    match id {
      "claudeDesktop" => Some(Client::ClaudeDesktop),
      "antigravity" => Some(Client::Antigravity),
      "codex" => Some(Client::Codex),
      _ => None,
    }
  }

  fn toml(self) -> bool {
    matches!(self, Client::Codex)
  }
}

/// Where each app keeps its config, from the environment (passed in, so tests can fake it).
pub struct Env {
  pub home: Option<PathBuf>,
  /// `%APPDATA%` on Windows.
  pub appdata: Option<PathBuf>,
  /// `$XDG_CONFIG_HOME` on Linux.
  pub xdg_config: Option<PathBuf>,
  /// `$CODEX_HOME`, which Codex reads instead of `~/.codex`.
  pub codex_home: Option<PathBuf>,
}

impl Env {
  pub fn from_process() -> Env {
    let var = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
    #[cfg(windows)]
    let home = var("USERPROFILE");
    #[cfg(not(windows))]
    let home = var("HOME");
    Env { home, appdata: var("APPDATA"), xdg_config: var("XDG_CONFIG_HOME"), codex_home: var("CODEX_HOME") }
  }
}

/// The app's own folder (it must exist: the app is installed) and its config file.
pub struct Location {
  pub root: PathBuf,
  pub file: PathBuf,
}

pub fn location(client: Client, env: &Env) -> Option<Location> {
  match client {
    Client::ClaudeDesktop => {
      #[cfg(target_os = "macos")]
      let root = env.home.as_ref()?.join("Library").join("Application Support").join("Claude");
      #[cfg(windows)]
      let root = env.appdata.as_ref()?.join("Claude");
      #[cfg(all(unix, not(target_os = "macos")))]
      let root = env.xdg_config.clone().or_else(|| env.home.as_ref().map(|h| h.join(".config")))?.join("Claude");
      let file = root.join("claude_desktop_config.json");
      Some(Location { root, file })
    }
    Client::Antigravity => {
      let root = env.home.as_ref()?.join(".gemini");
      let file = root.join("config").join("mcp_config.json");
      Some(Location { root, file })
    }
    Client::Codex => {
      let root = env.codex_home.clone().or_else(|| env.home.as_ref().map(|h| h.join(".codex")))?;
      let file = root.join("config.toml");
      Some(Location { root, file })
    }
  }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum State {
  /// The app's folder is not there.
  NotInstalled,
  /// No entry of ours (or no file yet).
  Absent,
  /// Our entry launches this app.
  Connected,
  /// Our entry launches something else: another copy, or a path that is gone.
  Other { command: Option<String>, exists: bool },
  /// The file does not parse; we will not touch it.
  Unreadable { reason: String },
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
  pub client: Client,
  /// The config file, for the pane to show.
  pub file: String,
  #[serde(flatten)]
  pub state: State,
}

/// Teacher-facing reasons a change was not made; the page words them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "code")]
pub enum Refusal {
  NotInstalled,
  Unreadable { reason: String },
  /// macOS runs an app straight from the download in a temporary place
  /// (`AppTranslocation`, or the mounted disk image): a path there is gone next launch.
  AppLocation,
  Io { message: String },
}

impl From<Unparsable> for Refusal {
  fn from(e: Unparsable) -> Self {
    Refusal::Unreadable { reason: e.0 }
  }
}

/// A config bigger than this is not one we should be editing.
const MAX_FILE: u64 = 4 * 1024 * 1024;

pub fn backup_path(file: &Path) -> PathBuf {
  let mut name = file.file_name().unwrap_or_default().to_os_string();
  name.push(".econ-studio.bak");
  file.with_file_name(name)
}

/// A binary path that will not be there next time the AI app starts it.
pub fn temporary_location(binary: &str) -> bool {
  binary.contains("/AppTranslocation/") || binary.starts_with("/Volumes/")
}

fn io(e: std::io::Error) -> Refusal {
  Refusal::Io { message: e.to_string() }
}

/// The file's text, `None` when there is no file. Follows a symlink.
fn read(file: &Path) -> Result<Option<String>, Refusal> {
  match fs::metadata(file) {
    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
    Err(e) => return Err(io(e)),
    Ok(m) if m.len() > MAX_FILE => return Err(Refusal::Unreadable { reason: "file too large".into() }),
    Ok(m) if !m.is_file() => return Err(Refusal::Unreadable { reason: "not a file".into() }),
    Ok(_) => {}
  }
  let bytes = fs::read(file).map_err(io)?;
  String::from_utf8(bytes).map(Some).map_err(|_| Refusal::Unreadable { reason: "not UTF-8 text".into() })
}

fn entry(client: Client, text: &str) -> Result<Entry, Unparsable> {
  if client.toml() {
    config::toml_entry(text)
  } else {
    config::json_entry(text)
  }
}

pub fn status(client: Client, loc: &Location, binary: &str) -> State {
  if !loc.root.is_dir() {
    return State::NotInstalled;
  }
  let text = match read(&loc.file) {
    Ok(None) => return State::Absent,
    Ok(Some(t)) => t,
    Err(Refusal::Unreadable { reason }) => return State::Unreadable { reason },
    Err(Refusal::Io { message }) => return State::Unreadable { reason: message },
    Err(_) => return State::Unreadable { reason: String::new() },
  };
  match entry(client, &text) {
    Err(e) => State::Unreadable { reason: e.0 },
    Ok(Entry::Absent) => State::Absent,
    Ok(e) if e.launches(binary) => State::Connected,
    Ok(Entry::Present { command, .. }) => {
      let exists = command.as_deref().is_some_and(|c| Path::new(c).is_file());
      State::Other { command, exists }
    }
  }
}

/// Replace `file` with `text`: backup first, temp file, same permissions, rename.
fn write(file: &Path, old: Option<&str>, text: &str) -> Result<(), Refusal> {
  // Through a symlink (a teacher's dotfiles): write the target, keep the link.
  let target = match fs::canonicalize(file) {
    Ok(real) => real,
    Err(_) => file.to_path_buf(),
  };
  let perms = fs::metadata(&target).ok().map(|m| m.permissions());
  if let Some(old) = old {
    let bak = backup_path(&target);
    // Gone first, so the copy is made readable by this user only: these files can hold tokens.
    let _ = fs::remove_file(&bak);
    write_private(&bak, old).map_err(io)?;
    if let Some(p) = &perms {
      fs::set_permissions(&bak, p.clone()).map_err(io)?;
    }
  }
  let mut tmp_name = target.file_name().unwrap_or_default().to_os_string();
  tmp_name.push(".econ-studio.tmp");
  let tmp = target.with_file_name(tmp_name);
  let result = (|| {
    let _ = fs::remove_file(&tmp);
    write_private(&tmp, text)?;
    if let Some(p) = &perms {
      fs::set_permissions(&tmp, p.clone())?;
    }
    fs::rename(&tmp, &target)
  })();
  if result.is_err() {
    let _ = fs::remove_file(&tmp);
  }
  result.map_err(io)
}

/// A new file only this user can read from its first byte (a client may put tokens in it).
fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
  use std::io::Write;
  let mut options = fs::OpenOptions::new();
  options.write(true).create_new(true);
  #[cfg(unix)]
  {
    use std::os::unix::fs::OpenOptionsExt;
    options.mode(0o600);
  }
  let mut file = options.open(path)?;
  file.write_all(text.as_bytes())?;
  file.sync_all()
}

/// Make the entry launch `binary --mcp`. Unchanged file when it already does.
pub fn connect(client: Client, loc: &Location, binary: &str) -> Result<State, Refusal> {
  if temporary_location(binary) {
    return Err(Refusal::AppLocation);
  }
  if !loc.root.is_dir() {
    return Err(Refusal::NotInstalled);
  }
  let old = read(&loc.file)?;
  let text = old.as_deref().unwrap_or("");
  if entry(client, text)?.launches(binary) {
    return Ok(State::Connected);
  }
  let new = if client.toml() { config::toml_connect(text, binary)? } else { config::json_connect(text, binary)? };
  if let Some(parent) = loc.file.parent() {
    fs::create_dir_all(parent).map_err(io)?;
  }
  write(&loc.file, old.as_deref(), &new)?;
  Ok(status(client, loc, binary))
}

/// Remove our entry. No file, or no entry: nothing written.
pub fn disconnect(client: Client, loc: &Location, binary: &str) -> Result<State, Refusal> {
  if !loc.root.is_dir() {
    return Err(Refusal::NotInstalled);
  }
  let Some(old) = read(&loc.file)? else {
    return Ok(State::Absent);
  };
  let new = if client.toml() { config::toml_disconnect(&old)? } else { config::json_disconnect(&old)? };
  if let Some(new) = new {
    write(&loc.file, Some(&old), &new)?;
  }
  Ok(status(client, loc, binary))
}

#[cfg(test)]
mod tests {
  use super::*;

  const BIN: &str = "/Applications/Econ Studio.app/Contents/MacOS/econ-worksheet";

  fn loc(dir: &Path, client: Client) -> Location {
    let root = dir.join(match client {
      Client::ClaudeDesktop => "Claude",
      Client::Antigravity => ".gemini",
      Client::Codex => ".codex",
    });
    let file = match client {
      Client::ClaudeDesktop => root.join("claude_desktop_config.json"),
      Client::Antigravity => root.join("config").join("mcp_config.json"),
      Client::Codex => root.join("config.toml"),
    };
    Location { root, file }
  }

  #[test]
  fn not_installed_is_left_alone() {
    let dir = tempfile::tempdir().unwrap();
    for c in Client::ALL {
      let l = loc(dir.path(), c);
      assert_eq!(status(c, &l, BIN), State::NotInstalled);
      assert_eq!(connect(c, &l, BIN), Err(Refusal::NotInstalled));
      assert_eq!(disconnect(c, &l, BIN), Err(Refusal::NotInstalled));
      assert!(!l.root.exists(), "{c:?} folder created");
    }
  }

  #[test]
  fn connect_creates_the_file_then_disconnect_empties_it() {
    let dir = tempfile::tempdir().unwrap();
    for c in Client::ALL {
      let l = loc(dir.path(), c);
      fs::create_dir_all(&l.root).unwrap();
      assert_eq!(status(c, &l, BIN), State::Absent);
      assert_eq!(connect(c, &l, BIN), Ok(State::Connected));
      assert!(l.file.is_file());
      // Nothing to back up when there was no file.
      assert!(!backup_path(&l.file).exists());
      #[cfg(unix)]
      {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(&l.file).unwrap().permissions().mode() & 0o777, 0o600);
      }
      assert_eq!(disconnect(c, &l, BIN), Ok(State::Absent));
      assert!(backup_path(&l.file).is_file());
    }
  }

  #[test]
  fn connect_keeps_the_rest_and_backs_up_the_old_file() {
    let dir = tempfile::tempdir().unwrap();
    let l = loc(dir.path(), Client::ClaudeDesktop);
    fs::create_dir_all(&l.root).unwrap();
    let before = "{\n  \"mcpServers\": {\n    \"files\": {\"command\": \"npx\"}\n  }\n}\n";
    fs::write(&l.file, before).unwrap();
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      fs::set_permissions(&l.file, fs::Permissions::from_mode(0o640)).unwrap();
    }
    assert_eq!(connect(Client::ClaudeDesktop, &l, BIN), Ok(State::Connected));
    let after = fs::read_to_string(&l.file).unwrap();
    assert!(after.contains("\"files\": {\"command\": \"npx\"},"));
    assert_eq!(fs::read_to_string(backup_path(&l.file)).unwrap(), before);
    #[cfg(unix)]
    {
      use std::os::unix::fs::PermissionsExt;
      assert_eq!(fs::metadata(&l.file).unwrap().permissions().mode() & 0o777, 0o640);
      assert_eq!(fs::metadata(backup_path(&l.file)).unwrap().permissions().mode() & 0o777, 0o640);
    }
    // Again: already connected, the file and the backup stay as they are.
    fs::write(backup_path(&l.file), "marker").unwrap();
    assert_eq!(connect(Client::ClaudeDesktop, &l, BIN), Ok(State::Connected));
    assert_eq!(fs::read_to_string(&l.file).unwrap(), after);
    assert_eq!(fs::read_to_string(backup_path(&l.file)).unwrap(), "marker");
    // Disconnect gives the old file back, byte for byte.
    assert_eq!(disconnect(Client::ClaudeDesktop, &l, BIN), Ok(State::Absent));
    assert_eq!(fs::read_to_string(&l.file).unwrap(), before);
    // No temp file left behind.
    let names: Vec<_> = fs::read_dir(&l.root).unwrap().map(|e| e.unwrap().file_name()).collect();
    assert_eq!(names.len(), 2, "{names:?}");
  }

  #[test]
  fn an_unparsable_file_is_refused_and_untouched() {
    let dir = tempfile::tempdir().unwrap();
    for (c, bad) in [(Client::ClaudeDesktop, "{\"mcpServers\": {,}}"), (Client::Codex, "model = ")] {
      let l = loc(dir.path(), c);
      fs::create_dir_all(&l.root).unwrap();
      fs::write(&l.file, bad).unwrap();
      assert!(matches!(status(c, &l, BIN), State::Unreadable { .. }));
      assert!(matches!(connect(c, &l, BIN), Err(Refusal::Unreadable { .. })));
      assert!(matches!(disconnect(c, &l, BIN), Err(Refusal::Unreadable { .. })));
      assert_eq!(fs::read_to_string(&l.file).unwrap(), bad);
      assert!(!backup_path(&l.file).exists());
    }
  }

  #[test]
  fn another_copy_is_reported_then_replaced() {
    let dir = tempfile::tempdir().unwrap();
    let l = loc(dir.path(), Client::Codex);
    fs::create_dir_all(&l.root).unwrap();
    fs::write(&l.file, "[mcp_servers.econ-studio]\ncommand = \"/gone/econ-worksheet\"\nargs = [\"--mcp\"]\n").unwrap();
    assert_eq!(
      status(Client::Codex, &l, BIN),
      State::Other { command: Some("/gone/econ-worksheet".into()), exists: false }
    );
    assert_eq!(connect(Client::Codex, &l, BIN), Ok(State::Connected));
  }

  #[test]
  fn a_temporary_app_location_is_refused() {
    let dir = tempfile::tempdir().unwrap();
    let l = loc(dir.path(), Client::ClaudeDesktop);
    fs::create_dir_all(&l.root).unwrap();
    for bin in [
      "/private/var/folders/xy/T/AppTranslocation/1234/d/Econ Studio.app/Contents/MacOS/econ-worksheet",
      "/Volumes/Econ Studio 0.12.0/Econ Studio.app/Contents/MacOS/econ-worksheet",
    ] {
      assert_eq!(connect(Client::ClaudeDesktop, &l, bin), Err(Refusal::AppLocation));
    }
    assert!(!l.file.exists());
    assert!(!temporary_location(BIN));
    assert!(!temporary_location(r"C:\Users\t\AppData\Local\Econ Studio\econ-worksheet.exe"));
  }

  #[cfg(unix)]
  #[test]
  fn a_symlinked_config_keeps_its_link() {
    let dir = tempfile::tempdir().unwrap();
    let l = loc(dir.path(), Client::Codex);
    fs::create_dir_all(&l.root).unwrap();
    let real = dir.path().join("dotfiles-codex.toml");
    fs::write(&real, "model = \"x\"\n").unwrap();
    std::os::unix::fs::symlink(&real, &l.file).unwrap();
    assert_eq!(connect(Client::Codex, &l, BIN), Ok(State::Connected));
    assert!(fs::symlink_metadata(&l.file).unwrap().file_type().is_symlink());
    assert!(fs::read_to_string(&real).unwrap().contains("econ-studio"));
    assert_eq!(fs::read_to_string(backup_path(&real)).unwrap(), "model = \"x\"\n");
  }

  #[test]
  fn locations_follow_the_environment() {
    let env = Env {
      home: Some(PathBuf::from("/home/t")),
      appdata: Some(PathBuf::from("/appdata")),
      xdg_config: None,
      codex_home: None,
    };
    let codex = location(Client::Codex, &env).unwrap();
    assert_eq!(codex.file, PathBuf::from("/home/t/.codex/config.toml"));
    let codex = location(Client::Codex, &Env { codex_home: Some(PathBuf::from("/c")), ..env }).unwrap();
    assert_eq!(codex.file, PathBuf::from("/c/config.toml"));
    let env = Env { home: Some(PathBuf::from("/home/t")), appdata: None, xdg_config: None, codex_home: None };
    let agy = location(Client::Antigravity, &env).unwrap();
    assert_eq!(agy.root, PathBuf::from("/home/t/.gemini"));
    assert_eq!(agy.file, PathBuf::from("/home/t/.gemini/config/mcp_config.json"));
    assert_eq!(Client::parse("codex"), Some(Client::Codex));
    assert_eq!(Client::parse("claudeCode"), None);
    assert_eq!(Client::parse("../etc"), None);
  }
}
