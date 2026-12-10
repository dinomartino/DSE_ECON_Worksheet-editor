//! The `esv1` format of Encrypted cloud (k-0814, phase 2 of the k-0804 plan).
//!
//! The spec is `docs/design/encrypted-cloud.md`; the frozen vectors are `vectors/esv1/`, and
//! `tests.rs` runs every one of them. This module is the format only: keys, records, objects,
//! the index and its acceptance rules. It has no Tauri command, touches no keychain and no
//! network, and nothing in the app calls it yet (phase 4 does).
//!
//! Section numbers in comments (§ 6.5 …) are the spec's.
//!
//! Rules this module keeps:
//! - Every key, salt, IV and nonce comes from [`rng`] (the OS source, `getrandom`). The
//!   `*_with` functions that take those bytes as arguments exist for the vectors and are
//!   `pub(crate)`.
//! - Every check runs in the spec's order and reports the spec's code ([`VaultError`]); the
//!   vectors assert the first failure.
//! - Commitments, tags, ids and proofs are compared in constant time ([`bytes::ct_eq`]).
//! - Secrets live in [`Key32`] (zeroed on drop); the password, the Argon2id output and the
//!   Argon2id memory are wiped after use (§ 4.3).
//! - No plaintext leaves [`object::open_object`] until every chunk and the framing passed (§ 2.4).

// Nothing in the app calls the vault yet (phase 4 does); the tests use all of it.
#![allow(dead_code)]

pub mod backup_code;
pub mod bytes;
pub mod device_name;
pub mod error;
pub mod gcm;
pub mod index;
pub mod json;
pub mod kdf;
pub mod keys;
pub mod object;
pub mod padme;
pub mod password;
pub mod rng;

pub use error::VaultError;
pub use keys::{Key32, VaultKeys};

/// 16-byte vault id (§ 3.3).
pub type VaultId = [u8; 16];
/// 16-byte device id (§ 3.3).
pub type DeviceId = [u8; 16];
/// 32-byte object id (§ 3.4).
pub type ObjectId = [u8; 32];

pub type Result<T> = std::result::Result<T, VaultError>;

#[cfg(test)]
mod tests;
#[cfg(test)]
mod properties;
