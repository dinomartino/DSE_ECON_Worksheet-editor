//! Starting Econ Studio for the AI app (k-0759 follow-up, u-i01z).
//!
//! When a tool call finds no relay, the `--mcp` bridge may start the app itself, with its
//! window showing, so the teacher sees each change: only if the teacher has turned "Let my AI
//! app use Econ Studio" on (the launch marker the switch writes, removed when they turn it off)
//! and the app is not already running (the presence lock every running app holds). Two files in
//! the 0700 MCP folder; no process list, no port.

use std::fs::{File, OpenOptions, TryLockError};
use std::io;
use std::path::Path;

use super::paths;

/// Hold the presence lock for as long as the returned file lives (the app's whole run).
/// `None`: the folder does not exist yet (the switch was never on, so nothing will start the
/// app), or another copy of the app holds it.
pub fn hold(dir: &Path) -> Option<File> {
  if !dir.is_dir() {
    return None;
  }
  let file = OpenOptions::new().create(true).truncate(false).write(true).open(paths::lock_path(dir)).ok()?;
  match file.try_lock() {
    Ok(()) => Some(file),
    Err(_) => None,
  }
}

/// Whether a running app holds the presence lock. When in doubt (an error other than "held"),
/// yes: a second window is worse than a call that asks the teacher to open the app.
pub fn app_running(dir: &Path) -> bool {
  let path = paths::lock_path(dir);
  if !path.exists() {
    return false;
  }
  let Ok(file) = OpenOptions::new().write(true).open(&path) else { return true };
  match file.try_lock() {
    Ok(()) => false,
    Err(TryLockError::WouldBlock) => true,
    Err(TryLockError::Error(_)) => true,
  }
}

/// The Settings switch on (`true`) or off: whether the bridge may start the app.
pub fn allow_launch(dir: &Path, allowed: bool) -> io::Result<()> {
  let path = paths::launch_path(dir);
  if allowed {
    std::fs::write(path, b"1")
  } else {
    match std::fs::remove_file(path) {
      Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
      _ => Ok(()),
    }
  }
}

pub fn launch_allowed(dir: &Path) -> bool {
  paths::launch_path(dir).is_file()
}

/// Start the app the way the teacher would, detached from the AI app, with no stdio of ours
/// (stdout is the MCP channel). macOS: through Launch Services (`open`), which also brings an
/// already running copy forward instead of starting a second.
pub fn launch_app() -> io::Result<()> {
  let exe = std::env::current_exe()?;
  launch(&exe)
}

#[cfg(target_os = "macos")]
fn launch(exe: &Path) -> io::Result<()> {
  use std::process::{Command, Stdio};
  let bundle = exe.ancestors().find(|p| p.extension().is_some_and(|e| e == "app"));
  let mut command = match bundle {
    Some(app) => {
      let mut c = Command::new("/usr/bin/open");
      c.arg(app);
      c
    }
    None => Command::new(exe),
  };
  command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(|_| ())
}

#[cfg(windows)]
fn launch(exe: &Path) -> io::Result<()> {
  use std::os::windows::process::CommandExt;
  use std::process::{Command, Stdio};
  const DETACHED_PROCESS: u32 = 0x0000_0008;
  const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
  Command::new(exe)
    .creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP)
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::null())
    .spawn()
    .map(|_| ())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn launch(exe: &Path) -> io::Result<()> {
  use std::os::unix::process::CommandExt;
  use std::process::{Command, Stdio};
  // Its own process group, so the AI app stopping the bridge does not take the window with it.
  Command::new(exe).process_group(0).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(|_| ())
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn the_marker_follows_the_switch() {
    let dir = tempfile::tempdir().unwrap();
    assert!(!launch_allowed(dir.path()));
    allow_launch(dir.path(), true).unwrap();
    assert!(launch_allowed(dir.path()));
    allow_launch(dir.path(), false).unwrap();
    assert!(!launch_allowed(dir.path()));
    // Off twice is fine.
    allow_launch(dir.path(), false).unwrap();
  }

  #[test]
  fn a_held_lock_reads_as_running_and_frees_when_the_app_ends() {
    let dir = tempfile::tempdir().unwrap();
    assert!(!app_running(dir.path()));
    let held = hold(dir.path()).expect("first copy holds it");
    assert!(app_running(dir.path()));
    // A second copy of the app does not get it.
    assert!(hold(dir.path()).is_none());
    drop(held);
    assert!(!app_running(dir.path()));
    // Asking leaves it free.
    assert!(hold(dir.path()).is_some());
  }

  #[test]
  fn no_folder_no_lock() {
    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("mcp");
    assert!(hold(&missing).is_none());
    assert!(!missing.exists());
    assert!(!app_running(&missing));
  }
}
