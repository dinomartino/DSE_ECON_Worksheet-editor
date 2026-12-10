//! Computer names (`ESDN`, § 7): each computer's name, encrypted for Mentor's computers list.

use unicode_normalization::UnicodeNormalization;

use super::bytes::{ct_eq, read_u32};
use super::gcm::{self, IV_LEN, TAG_LEN};
use super::kdf::{kdf, label};
use super::{rng, DeviceId, Result, VaultError, VaultKeys};

pub const MAGIC: &[u8; 4] = b"ESDN";
pub const Q_LEN: usize = 44;
const HEAD_LEN: usize = 88;
pub const MAX_NAME_BYTES: usize = 256;
const MIN_LEN: usize = HEAD_LEN + TAG_LEN + 1; // 105
const MAX_LEN: usize = HEAD_LEN + TAG_LEN + MAX_NAME_BYTES; // 360

pub(crate) fn seal_device_name_with(keys: &VaultKeys, device_id: &DeviceId, name: &str, iv: &[u8; IV_LEN]) -> Result<Vec<u8>> {
    let name: String = name.nfc().collect();
    if name.is_empty() || name.len() > MAX_NAME_BYTES {
        return Err(VaultError::BadRecord);
    }
    let mut q = [0u8; Q_LEN];
    q[..4].copy_from_slice(MAGIC);
    q[4] = 1;
    q[8..24].copy_from_slice(&keys.vault_id);
    q[24..28].copy_from_slice(&keys.generation.to_be_bytes());
    q[28..44].copy_from_slice(device_id);
    let mut r = Vec::with_capacity(HEAD_LEN + TAG_LEN + name.len());
    r.extend_from_slice(&q);
    r.extend_from_slice(kdf(keys.vk.as_bytes(), label::DEVICE_NAME_COMMIT, &q).as_bytes());
    r.extend_from_slice(iv);
    r.extend_from_slice(&gcm::seal(&kdf(keys.vk.as_bytes(), label::DEVICE_NAME_KEY, &q), iv, name.as_bytes(), &q));
    Ok(r)
}

/// Seals a computer's name (NFC, 1–256 bytes) under the generation `keys` holds.
pub fn seal_device_name(keys: &VaultKeys, device_id: &DeviceId, name: &str) -> Result<Vec<u8>> {
    seal_device_name_with(keys, device_id, name, &rng::bytes::<IV_LEN>()?)
}

/// Reads a computer's name for the row of `device_id`, § 7 in order.
pub fn open_device_name(record: &[u8], keys: &VaultKeys, device_id: &DeviceId) -> Result<String> {
    if record.len() < 8 {
        return Err(VaultError::BadRecord);
    }
    if &record[..4] != MAGIC {
        return Err(VaultError::BadMagic);
    }
    match record[4] {
        0 => return Err(VaultError::BadVersion),
        1 => {}
        _ => return Err(VaultError::NewerVersion),
    }
    if record.len() < MIN_LEN || record.len() > MAX_LEN || record[5..8] != [0, 0, 0] {
        return Err(VaultError::BadRecord);
    }
    if !ct_eq(&record[8..24], &keys.vault_id) {
        return Err(VaultError::WrongVault);
    }
    let g = read_u32(record, 24);
    if g < keys.min_generation || g < keys.generation {
        return Err(VaultError::OldGeneration);
    }
    if g > keys.generation {
        return Err(VaultError::UnknownGeneration);
    }
    if !ct_eq(&record[28..44], device_id) {
        return Err(VaultError::WrongObject);
    }
    let q = &record[..Q_LEN];
    if !ct_eq(kdf(keys.vk.as_bytes(), label::DEVICE_NAME_COMMIT, q).as_bytes(), &record[44..76]) {
        return Err(VaultError::CommitMismatch);
    }
    let mut iv = [0u8; IV_LEN];
    iv.copy_from_slice(&record[76..88]);
    let name = gcm::open(&kdf(keys.vk.as_bytes(), label::DEVICE_NAME_KEY, q), &iv, &record[88..], q)?;
    String::from_utf8(name).map_err(|_| VaultError::BadRecord)
}
