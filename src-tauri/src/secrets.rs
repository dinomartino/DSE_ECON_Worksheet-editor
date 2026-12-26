//! The AI provider keys and sign-ins in the OS keychain (macOS Keychain, Windows Credential Manager).
//!
//! Three commands, one item per account `ai:<provider>` under the app's identifier.
//! Keychain calls can block on a user prompt, so each runs on the blocking pool. Error
//! strings come from the platform and never contain the secret.
//!
//! Windows (k-1132): `keyring` writes items that travel with a school's roaming profile, so there the
//! items are written by `vault_wincred.rs`, which keeps them on this computer. An item an earlier
//! build saved is moved over by [`Moving`]: the old one goes only once the new one reads back the
//! same, so a key is never lost by the move; a failed move leaves the old key working.

use std::sync::Mutex;

const SERVICE: &str = "hk.econworksheet.desktop";

#[cfg(windows)]
use crate::vault_keychain::wincred;

/// `ai:` plus 2–16 lowercase ASCII letters; anything else never reaches the keychain.
fn valid_account(account: &str) -> bool {
  account.len() <= 19
    && account
      .strip_prefix("ai:")
      .is_some_and(|p| (2..=16).contains(&p.len()) && p.bytes().all(|b| b.is_ascii_lowercase()))
}

/// One place keys are kept. Deleting what is not there is not an error.
trait Place {
  fn read(&self, account: &str) -> Result<Option<String>, String>;
  fn write(&self, account: &str, secret: &str) -> Result<(), String>;
  fn delete(&self, account: &str) -> Result<(), String>;
}

/// `keyring`: every key on macOS, and what earlier builds saved on Windows.
struct Keyring;

impl Keyring {
  fn entry(account: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, account).map_err(|e| e.to_string())
  }
}

impl Place for Keyring {
  fn read(&self, account: &str) -> Result<Option<String>, String> {
    match Self::entry(account)?.get_password() {
      Ok(v) => Ok(Some(v)),
      Err(keyring::Error::NoEntry) => Ok(None),
      Err(e) => Err(e.to_string()),
    }
  }
  fn write(&self, account: &str, secret: &str) -> Result<(), String> {
    Self::entry(account)?.set_password(secret).map_err(|e| e.to_string())
  }
  fn delete(&self, account: &str) -> Result<(), String> {
    match Self::entry(account)?.delete_credential() {
      // Read back: macOS's answer to the delete never reaches `keyring`.
      Ok(()) => gone(Self::entry(account)?.get_password()),
      Err(keyring::Error::NoEntry) => Ok(()),
      Err(e) => Err(e.to_string()),
    }
  }
}

/// Credential Manager, this computer only.
#[cfg(windows)]
struct ThisComputer;

#[cfg(windows)]
impl Place for ThisComputer {
  fn read(&self, account: &str) -> Result<Option<String>, String> {
    match wincred::read(SERVICE, account).map_err(as_keyring_says)? {
      None => Ok(None),
      Some(blob) => String::from_utf8(blob).map(Some).map_err(|_| "Platform secure storage failure: not text".into()),
    }
  }
  fn write(&self, account: &str, secret: &str) -> Result<(), String> {
    wincred::write(SERVICE, account, secret.as_bytes()).map_err(as_keyring_says)
  }
  fn delete(&self, account: &str) -> Result<(), String> {
    wincred::delete(SERVICE, account).map_err(as_keyring_says)
  }
}

/// `src/platform/secrets.ts` reads which failure it was from `keyring`'s words.
/// 1312 is `ERROR_NO_SUCH_LOGON_SESSION`: no Credential Manager to reach.
#[cfg(any(windows, test))]
fn as_keyring_says(error: String) -> String {
  if error.contains("(Windows error 1312)") {
    format!("Couldn't access platform secure storage: {error}")
  } else {
    format!("Platform secure storage failure: {error}")
  }
}

/// Keys kept in `new`, with what earlier builds left in `old` moved over.
#[cfg(any(windows, test))]
struct Moving<N, O> {
  new: N,
  old: O,
}

#[cfg(any(windows, test))]
impl<N: Place, O: Place> Place for Moving<N, O> {
  /// The key kept here, else the old one, moved over on the way. An old item that can't be read is
  /// an error and stays: the teacher is told, and nothing is thrown away.
  fn read(&self, account: &str) -> Result<Option<String>, String> {
    if let Some(kept) = self.new.read(account)? {
      // The rest of a move that stopped half-way. An old item that says something else is not a
      // copy of this key (another computer's, still on an earlier build): not ours to delete.
      if matches!(self.old.read(account), Ok(Some(old)) if old == kept) {
        let _ = self.old.delete(account);
      }
      return Ok(Some(kept));
    }
    let Some(old) = self.old.read(account)? else { return Ok(None) };
    if self.new.write(account, &old).is_ok() {
      match self.new.read(account) {
        Ok(Some(back)) if back == old => {
          let _ = self.old.delete(account);
        }
        // Not what was written: never let it stand in for the key.
        _ => {
          let _ = self.new.delete(account);
        }
      }
    }
    Ok(Some(old))
  }

  /// The old item goes too: the teacher replaced that key.
  fn write(&self, account: &str, secret: &str) -> Result<(), String> {
    self.new.write(account, secret)?;
    let _ = self.old.delete(account);
    Ok(())
  }

  /// Both, and an error if either stays: a forgotten key must not come back from the old item.
  fn delete(&self, account: &str) -> Result<(), String> {
    let new = self.new.delete(account);
    let old = self.old.delete(account);
    new.and(old)
  }
}

#[cfg(windows)]
fn place() -> impl Place {
  Moving { new: ThisComputer, old: Keyring }
}
#[cfg(not(windows))]
fn place() -> impl Place {
  Keyring
}

/// One at a time: the move at the start and the page's own calls touch the same items.
static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());

fn with_place<T>(account: &str, run: impl FnOnce(&dyn Place) -> Result<T, String>) -> Result<T, String> {
  if !valid_account(account) {
    return Err("bad account".into());
  }
  let _turn = ONE_AT_A_TIME.lock().unwrap_or_else(|e| e.into_inner());
  run(&place())
}

/// Every account the page uses; `src/platform/secrets.test.ts` holds it to `PROVIDER_IDS`.
#[cfg(any(windows, test))]
const ACCOUNTS: [&str; 10] = [
  "ai:gemini", "ai:deepseek", "ai:qwen", "ai:openrouter", "ai:openai", "ai:anthropic", "ai:custom", "ai:ollama",
  "ai:mentor", "ai:vault",
];

/// At the start, on Windows: moves every key an earlier build saved, also those of providers no longer
/// used, which no read would reach. Quiet: a key that will not move still works, and says why when read.
#[cfg(windows)]
pub fn keep_on_this_computer() {
  tauri::async_runtime::spawn_blocking(|| {
    for account in ACCOUNTS {
      let _ = with_place(account, |p| p.read(account));
    }
  });
}

/// Whether a read after a delete shows the key is gone.
fn gone(read: Result<String, keyring::Error>) -> Result<(), String> {
  match read {
    Err(keyring::Error::NoEntry) => Ok(()),
    Ok(_) => Err("the key could not be deleted".into()),
    Err(e) => Err(e.to_string()),
  }
}

#[tauri::command]
pub async fn secret_get(account: String) -> Result<Option<String>, String> {
  tauri::async_runtime::spawn_blocking(move || with_place(&account, |p| p.read(&account)))
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn secret_set(account: String, secret: String) -> Result<(), String> {
  if secret.is_empty() || secret.len() > 512 {
    return Err("bad secret".into());
  }
  tauri::async_runtime::spawn_blocking(move || with_place(&account, |p| p.write(&account, &secret)))
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn secret_delete(account: String) -> Result<(), String> {
  tauri::async_runtime::spawn_blocking(move || with_place(&account, |p| p.delete(&account)))
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
  use super::{as_keyring_says, gone, valid_account, Moving, Place, ACCOUNTS};
  use std::cell::{Cell, RefCell};
  use std::collections::HashMap;

  /// A place that can be told to refuse, or to give back something else than it was given.
  #[derive(Default)]
  struct Shelf {
    items: RefCell<HashMap<String, String>>,
    no_read: Cell<bool>,
    no_write: Cell<bool>,
    no_delete: Cell<bool>,
    garbles: Cell<bool>,
  }
  impl Shelf {
    fn with(secret: &str) -> Self {
      let shelf = Self::default();
      shelf.items.borrow_mut().insert("ai:gemini".into(), secret.into());
      shelf
    }
    fn held(&self) -> Option<String> {
      self.items.borrow().get("ai:gemini").cloned()
    }
  }
  impl Place for Shelf {
    fn read(&self, account: &str) -> Result<Option<String>, String> {
      if self.no_read.get() { return Err("no read".into()) }
      Ok(self.items.borrow().get(account).cloned())
    }
    fn write(&self, account: &str, secret: &str) -> Result<(), String> {
      if self.no_write.get() { return Err("no write".into()) }
      let kept = if self.garbles.get() { "garbled" } else { secret };
      self.items.borrow_mut().insert(account.into(), kept.into());
      Ok(())
    }
    fn delete(&self, account: &str) -> Result<(), String> {
      if self.no_delete.get() { return Err("no delete".into()) }
      self.items.borrow_mut().remove(account);
      Ok(())
    }
  }
  fn read(m: &Moving<Shelf, Shelf>) -> Result<Option<String>, String> {
    m.read("ai:gemini")
  }

  #[test]
  fn a_key_saved_the_old_way_is_moved_to_this_computer() {
    let m = Moving { new: Shelf::default(), old: Shelf::with("sk-old") };
    assert_eq!(read(&m), Ok(Some("sk-old".into())));
    assert_eq!((m.new.held(), m.old.held()), (Some("sk-old".into()), None));
    assert_eq!(read(&m), Ok(Some("sk-old".into())));
  }

  #[test]
  fn a_move_that_fails_leaves_the_old_key_working() {
    let m = Moving { new: Shelf::default(), old: Shelf::with("sk-old") };
    m.new.no_write.set(true);
    assert_eq!(read(&m), Ok(Some("sk-old".into())));
    assert_eq!((m.new.held(), m.old.held()), (None, Some("sk-old".into())));
    // Written, but it reads back as something else: that never stands in for the key.
    m.new.no_write.set(false);
    m.new.garbles.set(true);
    assert_eq!(read(&m), Ok(Some("sk-old".into())));
    assert_eq!((m.new.held(), m.old.held()), (None, Some("sk-old".into())));
    // The old one would not go: both hold it until a later read finishes the move.
    m.new.garbles.set(false);
    m.old.no_delete.set(true);
    assert_eq!(read(&m), Ok(Some("sk-old".into())));
    assert_eq!((m.new.held(), m.old.held()), (Some("sk-old".into()), Some("sk-old".into())));
    m.old.no_delete.set(false);
    assert_eq!(read(&m), Ok(Some("sk-old".into())));
    assert_eq!(m.old.held(), None);
  }

  #[test]
  fn an_old_key_that_cannot_be_read_is_an_error_and_stays() {
    let m = Moving { new: Shelf::default(), old: Shelf::with("sk-old") };
    m.old.no_read.set(true);
    assert!(read(&m).is_err());
    assert_eq!((m.new.held(), m.old.held()), (None, Some("sk-old".into())));
    // Neither can a place here that will not read be taken for an empty one.
    let m = Moving { new: Shelf::with("sk-new"), old: Shelf::with("sk-old") };
    m.new.no_read.set(true);
    assert!(read(&m).is_err());
    assert_eq!((m.new.held(), m.old.held()), (Some("sk-new".into()), Some("sk-old".into())));
  }

  #[test]
  fn a_different_old_key_beside_the_one_here_is_left_alone() {
    let m = Moving { new: Shelf::with("sk-here"), old: Shelf::with("sk-other-computer") };
    assert_eq!(read(&m), Ok(Some("sk-here".into())));
    assert_eq!(m.old.held(), Some("sk-other-computer".into()));
  }

  #[test]
  fn saving_replaces_both_and_forgetting_removes_both() {
    let m = Moving { new: Shelf::default(), old: Shelf::with("sk-old") };
    assert_eq!(m.write("ai:gemini", "sk-new"), Ok(()));
    assert_eq!((m.new.held(), m.old.held()), (Some("sk-new".into()), None));
    let m = Moving { new: Shelf::with("sk-new"), old: Shelf::with("sk-old") };
    assert_eq!(m.delete("ai:gemini"), Ok(()));
    assert_eq!((m.new.held(), m.old.held()), (None, None));
    let m = Moving { new: Shelf::default(), old: Shelf::with("sk-old") };
    m.old.no_delete.set(true);
    assert!(m.delete("ai:gemini").is_err());
  }

  #[test]
  fn windows_errors_use_the_words_the_page_reads() {
    let said = |code: u32| as_keyring_says(format!("CredReadW failed (Windows error {code})"));
    assert!(said(1312).starts_with("Couldn't access platform secure storage"));
    assert!(said(5).starts_with("Platform secure storage failure"));
    assert!(ACCOUNTS.iter().all(|a| valid_account(a)));
  }

  #[test]
  fn a_key_still_there_after_a_delete_is_an_error() {
    assert_eq!(gone(Err(keyring::Error::NoEntry)), Ok(()));
    let err = gone(Ok("sk-still-here".into())).unwrap_err();
    assert!(!err.contains("sk-still-here"));
    assert!(gone(Err(keyring::Error::BadEncoding(b"sk".to_vec()))).is_err());
  }

  #[test]
  fn account_validation() {
    for ok in ["ai:gemini", "ai:deepseek", "ai:qwen", "ai:openrouter", "ai:ollama", "ai:ab", "ai:abcdefghijklmnop"] {
      assert!(valid_account(ok), "{ok} should be accepted");
    }
    for bad in [
      "", "ai:", "ai:a", "ai:abcdefghijklmnopq", "ai:Gemini", "ai:gem-ini", "ai:gem1ni", "gemini",
      "AI:gemini", "ai:gemini ", " ai:gemini", "ai:../x", "ai:gëmini", "xx:gemini",
    ] {
      assert!(!valid_account(bad), "{bad:?} should be refused");
    }
  }
}
