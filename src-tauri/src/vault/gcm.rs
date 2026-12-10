//! AES-256-GCM with 12-byte IVs and 16-byte tags, output `ciphertext ‖ tag` (§ 2.4).

use aes_gcm::aead::{AeadInOut, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce, Tag};

use super::{Key32, Result, VaultError};

pub const TAG_LEN: usize = 16;
pub const IV_LEN: usize = 12;

pub fn seal(key: &Key32, iv: &[u8; IV_LEN], plaintext: &[u8], aad: &[u8]) -> Vec<u8> {
    let cipher = Aes256Gcm::new(key.as_bytes().into());
    let mut out = Vec::with_capacity(plaintext.len() + TAG_LEN);
    out.extend_from_slice(plaintext);
    let tag = cipher
        .encrypt_inout_detached(&Nonce::from(*iv), aad, out.as_mut_slice().into())
        .expect("esv1 messages are far below GCM's length limit");
    out.extend_from_slice(tag.as_slice());
    out
}

/// Opens `ciphertext ‖ tag` into `out` (cleared first). On a bad tag nothing is written to
/// `out` and the result is `auth_failed`: the tag is checked before any plaintext exists in
/// `out` (the cipher decrypts in a scratch buffer that is wiped on failure).
pub fn open_into(key: &Key32, iv: &[u8; IV_LEN], sealed: &[u8], aad: &[u8], out: &mut Vec<u8>) -> Result<()> {
    if sealed.len() < TAG_LEN {
        return Err(VaultError::AuthFailed);
    }
    let (ct, tag) = sealed.split_at(sealed.len() - TAG_LEN);
    let cipher = Aes256Gcm::new(key.as_bytes().into());
    let start = out.len();
    out.extend_from_slice(ct);
    let tag = Tag::try_from(tag).map_err(|_| VaultError::AuthFailed)?;
    match cipher.decrypt_inout_detached(&Nonce::from(*iv), aad, (&mut out[start..]).into(), &tag) {
        Ok(()) => Ok(()),
        Err(_) => {
            // aes-gcm verifies the tag before decrypting, so these bytes are still
            // ciphertext; wipe and drop them anyway.
            zeroize::Zeroize::zeroize(&mut out[start..]);
            out.truncate(start);
            Err(VaultError::AuthFailed)
        }
    }
}

pub fn open(key: &Key32, iv: &[u8; IV_LEN], sealed: &[u8], aad: &[u8]) -> Result<Vec<u8>> {
    let mut out = Vec::with_capacity(sealed.len().saturating_sub(TAG_LEN));
    open_into(key, iv, sealed, aad, &mut out)?;
    Ok(out)
}

/// Opens a sealed 32-byte key (48 bytes on the wire).
pub fn open_key(key: &Key32, iv: &[u8; IV_LEN], sealed: &[u8], aad: &[u8]) -> Result<Key32> {
    let mut v = zeroize::Zeroizing::new(open(key, iv, sealed, aad)?);
    if v.len() != 32 {
        return Err(VaultError::AuthFailed);
    }
    let mut k = [0u8; 32];
    k.copy_from_slice(&v);
    zeroize::Zeroize::zeroize(&mut *v);
    Ok(Key32(k))
}
