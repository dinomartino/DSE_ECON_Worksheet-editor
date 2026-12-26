//! Where this computer keeps the vault key between runs (k-0857, PLAN § 3.1).
//!
//! One item, service `hk.econworksheet.desktop`, account `vault:key`, holding the JSON
//! `{vaultId, generation, deviceId, minGeneration, vk, passwordWrapSha256}` (`vk` in hex). macOS:
//! the Keychain through `keyring`. Windows: Credential Manager through `vault_wincred.rs`, which
//! persists on this machine only (`keyring` would write an enterprise credential that roams).
//! The same module keeps the AI keys there (`secrets.rs`). Everything else: `keyring`. Tests use [`MemoryShelf`].
//!
//! Errors are the platform's message, never the item.

#[cfg(test)]
use std::sync::Mutex;

use zeroize::Zeroizing;

pub const SERVICE: &str = "hk.econworksheet.desktop";
pub const ACCOUNT: &str = "vault:key";

#[cfg(windows)]
#[path = "vault_wincred.rs"]
pub mod wincred;

/// The keychain slot, as the vault core sees it.
pub trait Shelf: Send + Sync {
    fn load(&self) -> Result<Option<Zeroizing<Vec<u8>>>, String>;
    fn store(&self, item: &[u8]) -> Result<(), String>;
    fn delete(&self) -> Result<(), String>;
}

/// The operating system's keychain.
pub struct SystemShelf;

#[cfg(windows)]
impl Shelf for SystemShelf {
    fn load(&self) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
        wincred::read(SERVICE, ACCOUNT).map(|v| v.map(Zeroizing::new))
    }
    fn store(&self, item: &[u8]) -> Result<(), String> {
        wincred::write(SERVICE, ACCOUNT, item)
    }
    fn delete(&self) -> Result<(), String> {
        wincred::delete(SERVICE, ACCOUNT)
    }
}

#[cfg(not(windows))]
impl SystemShelf {
    fn entry() -> Result<keyring::Entry, String> {
        keyring::Entry::new(SERVICE, ACCOUNT).map_err(|e| e.to_string())
    }
}

#[cfg(not(windows))]
impl Shelf for SystemShelf {
    fn load(&self) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
        match Self::entry()?.get_secret() {
            Ok(v) => Ok(Some(Zeroizing::new(v))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    fn store(&self, item: &[u8]) -> Result<(), String> {
        Self::entry()?.set_secret(item).map_err(|e| e.to_string())
    }
    fn delete(&self) -> Result<(), String> {
        match Self::entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

/// An in-memory stand-in for tests: never touches a real keychain.
#[cfg(test)]
#[derive(Default)]
pub struct MemoryShelf {
    item: Mutex<Option<Vec<u8>>>,
}

#[cfg(test)]
impl MemoryShelf {
    pub fn peek(&self) -> Option<Vec<u8>> {
        self.item.lock().unwrap().clone()
    }
    pub fn put(&self, item: &[u8]) {
        *self.item.lock().unwrap() = Some(item.to_vec());
    }
}

#[cfg(test)]
impl Shelf for MemoryShelf {
    fn load(&self) -> Result<Option<Zeroizing<Vec<u8>>>, String> {
        Ok(self.item.lock().unwrap().clone().map(Zeroizing::new))
    }
    fn store(&self, item: &[u8]) -> Result<(), String> {
        self.put(item);
        Ok(())
    }
    fn delete(&self) -> Result<(), String> {
        *self.item.lock().unwrap() = None;
        Ok(())
    }
}
