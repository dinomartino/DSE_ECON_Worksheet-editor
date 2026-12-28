//! Windows Credential Manager, local-machine persistence (k-0857, PLAN § 3.1 / R12).
//!
//! `keyring` 3.6 writes `CRED_PERSIST_ENTERPRISE`, which roams with a school's roaming profile;
//! the vault key must not leave this computer, so this module writes `CRED_PERSIST_LOCAL_MACHINE`
//! itself, and since k-1132 the AI keys of `secrets.rs` too. Self-contained on purpose (std and `windows-sys` only): `/tmp/k0857-wincheck` includes
//! just this file to `cargo check` it for Windows from Linux.
//!
//! One generic credential per `(service, account)`: target name `service/account`, the blob is
//! the item's bytes. Errors are the Win32 error number in words, never the blob.

use std::ptr;

use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
use windows_sys::Win32::Security::Credentials::{
    CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
};

/// Credential blobs are at most 5 × 512 bytes (`CRED_MAX_CREDENTIAL_BLOB_SIZE`).
pub const MAX_BLOB: usize = 2560;

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn target(service: &str, account: &str) -> Vec<u16> {
    wide(&format!("{service}/{account}"))
}

fn last_error(what: &str) -> String {
    // SAFETY: GetLastError has no preconditions.
    let code = unsafe { GetLastError() };
    format!("{what} failed (Windows error {code})")
}

/// Stores `blob` under `service/account`, replacing any earlier one; persists on this computer only.
pub fn write(service: &str, account: &str, blob: &[u8]) -> Result<(), String> {
    if blob.is_empty() || blob.len() > MAX_BLOB {
        return Err("credential blob has a bad size".into());
    }
    let mut target = target(service, account);
    let mut user = wide(account);
    // SAFETY: CREDENTIALW is plain data; all-zero is a valid empty value.
    let mut cred: CREDENTIALW = unsafe { std::mem::zeroed() };
    cred.Type = CRED_TYPE_GENERIC;
    cred.TargetName = target.as_mut_ptr();
    cred.UserName = user.as_mut_ptr();
    cred.CredentialBlobSize = blob.len() as u32;
    // CredWriteW only reads the blob.
    cred.CredentialBlob = blob.as_ptr() as *mut u8;
    cred.Persist = CRED_PERSIST_LOCAL_MACHINE;
    // SAFETY: `cred` points at buffers that outlive the call.
    if unsafe { CredWriteW(&cred, 0) } == 0 {
        return Err(last_error("CredWriteW"));
    }
    Ok(())
}

/// The blob under `service/account`, or `None` when there is none.
pub fn read(service: &str, account: &str) -> Result<Option<Vec<u8>>, String> {
    let target = target(service, account);
    let mut found: *mut CREDENTIALW = ptr::null_mut();
    // SAFETY: `found` receives a buffer the system allocated; freed with CredFree below.
    if unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut found) } == 0 {
        // SAFETY: no preconditions.
        if unsafe { GetLastError() } == ERROR_NOT_FOUND {
            return Ok(None);
        }
        return Err(last_error("CredReadW"));
    }
    // SAFETY: CredReadW succeeded, so `found` is valid and its blob is `CredentialBlobSize` bytes.
    let blob = unsafe {
        let c = &*found;
        if c.CredentialBlob.is_null() || c.CredentialBlobSize == 0 {
            Vec::new()
        } else {
            std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize).to_vec()
        }
    };
    // SAFETY: `found` came from CredReadW. Wipe the system's copy of the blob first.
    unsafe {
        let c = &*found;
        if !c.CredentialBlob.is_null() {
            ptr::write_bytes(c.CredentialBlob, 0, c.CredentialBlobSize as usize);
        }
        CredFree(found as *const _);
    }
    Ok(Some(blob))
}

/// Deletes `service/account`; no credential is not an error.
pub fn delete(service: &str, account: &str) -> Result<(), String> {
    let target = target(service, account);
    // SAFETY: `target` is a NUL-terminated wide string.
    if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } == 0 {
        // SAFETY: no preconditions.
        if unsafe { GetLastError() } == ERROR_NOT_FOUND {
            return Ok(());
        }
        return Err(last_error("CredDeleteW"));
    }
    Ok(())
}
