//! Save before closing (k-0831, user u-bq08: "make it like Word"). Closing the window or quitting
//! with unsaved edits asks the page, which shows Save / Don't Save / Cancel; with everything
//! saved the app closes at once, without asking the page.
//!
//! How Tauri 2.11 ends an app on macOS, and so what can be held:
//! - **Window close** (red button, ⌘W through the menu's Close Window) is `WindowEvent::CloseRequested`,
//!   which `prevent_close` holds. On Windows and Linux too (Alt+F4, the title bar ✕).
//! - **⌘Q from Tauri's default menu can't be held.** Its Quit item is muda's predefined one, which
//!   sends `terminate:` straight to NSApplication; tao has no `applicationShouldTerminate:`, so the
//!   app ends with no `CloseRequested` and no preventable `ExitRequested`. So on macOS the app
//!   builds Tauri's default menu with that one item swapped for our own "Quit Econ Studio" (⌘Q),
//!   which asks here first (`app_menu`).
//! - Still not held (no hook in tao): Quit from the Dock's menu, logging out, shutting down.
//!
//! The page tells Rust whether anything is unsaved (`close_guard_set`), so a page that is stuck or
//! not loaded never asks: with nothing unsaved, close goes through. With something unsaved, the page
//! must answer `close_guard_ack` within `ACK_TIMEOUT` or the app closes anyway, so a hung page can
//! never trap the teacher in the app. Once acknowledged, Rust waits for the teacher's choice
//! (`close_guard_answer`): close (Save landed, or Don't Save) or stay (Cancel). Asking to close again
//! while it waits asks the page again, with a new timer: a page that hung after its first answer
//! can't trap the teacher either, and a live one simply answers again and keeps its dialog.

use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

/// The event the page listens for. Payload: `"window"` or `"quit"`.
pub const CLOSE_EVENT: &str = "econ://close-requested";
/// The id of our Quit menu item (macOS).
pub const QUIT_ID: &str = "econ-quit";
/// How long the page has to say it heard a close request before the app closes anyway.
pub const ACK_TIMEOUT: Duration = Duration::from_secs(3);

/// What a close request leads to.
#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
  /// Nothing unsaved, or the teacher already chose: let it close.
  Close,
  /// Ask the page; `Some(id)` needs its ack timer started, `None` one is already running.
  Ask(Option<u64>),
}

#[derive(Debug, Default)]
struct Inner {
  unsaved: bool,
  allowed: bool,
  /// The open request, and whether the page acknowledged it.
  pending: Option<(u64, bool)>,
  next: u64,
}

/// The guard's state; pure, so the rules are tested without a window.
#[derive(Debug, Default)]
pub struct CloseGuard(Mutex<Inner>);

impl CloseGuard {
  pub fn set_unsaved(&self, unsaved: bool) {
    self.0.lock().unwrap().unsaved = unsaved;
  }

  pub fn request(&self) -> Decision {
    let mut inner = self.0.lock().unwrap();
    if inner.allowed || !inner.unsaved {
      return Decision::Close;
    }
    if matches!(inner.pending, Some((_, false))) {
      return Decision::Ask(None);
    }
    inner.next += 1;
    let id = inner.next;
    inner.pending = Some((id, false));
    Decision::Ask(Some(id))
  }

  pub fn ack(&self) {
    if let Some((_, acked)) = self.0.lock().unwrap().pending.as_mut() {
      *acked = true;
    }
  }

  /// The teacher's choice. `true`: close from now on (every later request too).
  pub fn answer(&self, close: bool) {
    let mut inner = self.0.lock().unwrap();
    inner.pending = None;
    if close {
      inner.allowed = true;
    }
  }

  /// The ack timer for request `id` ran out: true (and close allowed) if the page never answered.
  pub fn timed_out(&self, id: u64) -> bool {
    let mut inner = self.0.lock().unwrap();
    if inner.pending == Some((id, false)) {
      inner.pending = None;
      inner.allowed = true;
      return true;
    }
    false
  }
}

/// A close or quit request from the window or the menu. Returns whether it may go through now.
pub fn handle_request<R: Runtime>(app: &AppHandle<R>, kind: &str) -> bool {
  let guard = app.state::<CloseGuard>();
  match guard.request() {
    Decision::Close => true,
    Decision::Ask(new) => {
      let _ = app.emit(CLOSE_EVENT, kind);
      if let Some(id) = new {
        let app = app.clone();
        std::thread::spawn(move || {
          std::thread::sleep(ACK_TIMEOUT);
          if app.state::<CloseGuard>().timed_out(id) {
            app.exit(0);
          }
        });
      }
      false
    }
  }
}

#[tauri::command]
pub fn close_guard_set(guard: State<'_, CloseGuard>, unsaved: bool) {
  guard.set_unsaved(unsaved);
}

#[tauri::command]
pub fn close_guard_ack(guard: State<'_, CloseGuard>) {
  guard.ack();
}

/// `close`: Save landed or Don't Save; the app ends. Otherwise (Cancel) it stays open.
#[tauri::command]
pub fn close_guard_answer<R: Runtime>(app: AppHandle<R>, guard: State<'_, CloseGuard>, close: bool) {
  guard.answer(close);
  if close {
    app.exit(0);
  }
}

/// Tauri's default macOS menu with its Quit swapped for one that asks first (see the module note).
/// Compiled in tests too, so Linux CI type-checks it.
#[cfg(any(target_os = "macos", test))]
pub fn app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<tauri::menu::Menu<R>> {
  use tauri::menu::{Menu, MenuItem, MenuItemKind};
  let menu = Menu::default(app)?;
  if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() {
    let items = app_menu.items()?;
    let quit = items.iter().rposition(|item| match item {
      MenuItemKind::Predefined(p) => p.text().is_ok_and(|t| t.starts_with("Quit")),
      _ => false,
    });
    if let Some(position) = quit {
      let name = app.package_info().name.clone();
      app_menu.remove_at(position)?;
      let ours = MenuItem::with_id(app, QUIT_ID, format!("Quit {name}"), true, Some("CmdOrCtrl+Q"))?;
      app_menu.insert(&ours, position)?;
    }
  }
  Ok(menu)
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn nothing_unsaved_closes_at_once() {
    let guard = CloseGuard::default();
    assert_eq!(guard.request(), Decision::Close);
  }

  #[test]
  fn unsaved_asks_once_and_repeats_join_the_open_request() {
    let guard = CloseGuard::default();
    guard.set_unsaved(true);
    assert_eq!(guard.request(), Decision::Ask(Some(1)));
    assert_eq!(guard.request(), Decision::Ask(None));
  }

  #[test]
  fn cancel_keeps_it_open_and_a_later_close_asks_again() {
    let guard = CloseGuard::default();
    guard.set_unsaved(true);
    assert_eq!(guard.request(), Decision::Ask(Some(1)));
    guard.ack();
    guard.answer(false);
    assert_eq!(guard.request(), Decision::Ask(Some(2)));
  }

  #[test]
  fn save_or_dont_save_lets_every_later_request_through() {
    let guard = CloseGuard::default();
    guard.set_unsaved(true);
    let _ = guard.request();
    guard.ack();
    guard.answer(true);
    assert_eq!(guard.request(), Decision::Close);
  }

  #[test]
  fn a_page_that_never_acknowledges_lets_the_app_close() {
    let guard = CloseGuard::default();
    guard.set_unsaved(true);
    let Decision::Ask(Some(id)) = guard.request() else { panic!("expected a new request") };
    assert!(guard.timed_out(id));
    assert_eq!(guard.request(), Decision::Close);
  }

  #[test]
  fn an_acknowledged_request_waits_for_the_teacher() {
    let guard = CloseGuard::default();
    guard.set_unsaved(true);
    let Decision::Ask(Some(id)) = guard.request() else { panic!("expected a new request") };
    guard.ack();
    assert!(!guard.timed_out(id));
  }

  #[test]
  fn asking_again_after_the_page_answered_checks_it_is_still_alive() {
    let guard = CloseGuard::default();
    guard.set_unsaved(true);
    let _ = guard.request();
    guard.ack();
    // Alive: it answers again, and the open dialog keeps waiting.
    let Decision::Ask(Some(again)) = guard.request() else { panic!("expected a new timer") };
    guard.ack();
    assert!(!guard.timed_out(again));
    // Hung: no answer this time, so the app closes.
    let Decision::Ask(Some(last)) = guard.request() else { panic!("expected a new timer") };
    assert!(guard.timed_out(last));
    assert_eq!(guard.request(), Decision::Close);
  }

  #[test]
  fn an_old_timer_does_not_close_a_newer_request() {
    let guard = CloseGuard::default();
    guard.set_unsaved(true);
    let Decision::Ask(Some(first)) = guard.request() else { panic!() };
    guard.ack();
    guard.answer(false);
    let Decision::Ask(Some(_second)) = guard.request() else { panic!() };
    assert!(!guard.timed_out(first));
  }

  #[test]
  fn saved_since_the_request_closes_on_the_next_one() {
    let guard = CloseGuard::default();
    guard.set_unsaved(true);
    let _ = guard.request();
    guard.ack();
    guard.answer(false);
    guard.set_unsaved(false);
    assert_eq!(guard.request(), Decision::Close);
  }
}
