//! Where the bridge and the app meet. Both sides compute it the same way, from the
//! environment alone (the bridge runs without Tauri), so they can never disagree.

use std::path::PathBuf;

/// The app's identifier (`tauri.conf.json`), the folder name under the data directory.
pub const IDENTIFIER: &str = "hk.econworksheet.desktop";

/// Overrides the folder; tests and the hand-run harness point both sides at a temp dir.
pub const DIR_ENV: &str = "ECON_STUDIO_MCP_DIR";

/// `<app data>/mcp`: the token, the tool list and (not on Windows) the socket.
/// Matches Tauri's `app_data_dir()`: Application Support on macOS, Roaming AppData on
/// Windows, `$XDG_DATA_HOME` (else `~/.local/share`) on Linux.
pub fn default_dir() -> Option<PathBuf> {
  if let Some(dir) = std::env::var_os(DIR_ENV).filter(|d| !d.is_empty()) {
    return Some(PathBuf::from(dir));
  }
  data_dir().map(|d| d.join(IDENTIFIER).join("mcp"))
}

#[cfg(target_os = "macos")]
fn data_dir() -> Option<PathBuf> {
  std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Library").join("Application Support"))
}

#[cfg(windows)]
fn data_dir() -> Option<PathBuf> {
  std::env::var_os("APPDATA").map(PathBuf::from)
}

#[cfg(all(unix, not(target_os = "macos")))]
fn data_dir() -> Option<PathBuf> {
  std::env::var_os("XDG_DATA_HOME")
    .filter(|d| !d.is_empty())
    .map(PathBuf::from)
    .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local").join("share")))
}

pub fn token_path(dir: &std::path::Path) -> PathBuf {
  dir.join("token")
}

pub fn tools_path(dir: &std::path::Path) -> PathBuf {
  dir.join("tools.json")
}

/// Held (locked) by every running app: the bridge never starts a second (`presence.rs`).
pub fn lock_path(dir: &std::path::Path) -> PathBuf {
  dir.join("app.lock")
}

/// Present while the Settings switch is on: the bridge may start the app (`presence.rs`).
pub fn launch_path(dir: &std::path::Path) -> PathBuf {
  dir.join("launch-ok")
}

#[cfg(unix)]
pub fn socket_path(dir: &std::path::Path) -> PathBuf {
  dir.join("s.sock")
}

/// macOS caps a socket path at 104 bytes (`sun_path`), Linux at 108; stay under both.
#[cfg(unix)]
pub const SOCKET_PATH_MAX: usize = 100;

/// One pipe per Windows user: named pipes share one namespace across sessions.
#[cfg(windows)]
pub fn pipe_name() -> String {
  let user: String = std::env::var("USERNAME")
    .unwrap_or_default()
    .chars()
    .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
    .take(64)
    .collect();
  format!(r"\\.\pipe\econ-studio-mcp-{user}")
}
