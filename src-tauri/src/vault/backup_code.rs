//! The backup code (§ 5): 16 random bytes as 26 Crockford base32 digits plus 2 check digits
//! (mod 1021), and the code wrap record `ESCW`.

use zeroize::{Zeroize, ZeroizeOnDrop};

use super::bytes::{ct_eq, read_u32};
use super::gcm::{self, IV_LEN};
use super::kdf::{kdf, label};
use super::password::Unlocked;
use super::{rng, Key32, Result, VaultError, VaultId};

const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CHECK_MOD: u128 = 1021;
const DIGITS: usize = 28;

/// The code's 16-byte secret. Wiped on drop, never printed.
#[derive(Clone, Zeroize, ZeroizeOnDrop, PartialEq, Eq)]
pub struct CodeSecret(pub(crate) [u8; 16]);

impl CodeSecret {
    pub fn from_bytes(b: [u8; 16]) -> Self {
        CodeSecret(b)
    }
    pub fn as_bytes(&self) -> &[u8; 16] {
        &self.0
    }
    pub fn generate() -> Result<Self> {
        Ok(CodeSecret(rng::bytes::<16>()?))
    }
}

impl std::fmt::Debug for CodeSecret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("CodeSecret(…)")
    }
}

/// Prints the code: seven groups of four, e.g. `7KBV-38P8-6J52-HW46-8529-C0GZ-7C8C` (§ 5.1).
pub fn encode(secret: &CodeSecret) -> String {
    let n = u128::from_be_bytes(secret.0);
    let mut d = [0u8; DIGITS];
    let mut x = n;
    for i in (0..26).rev() {
        d[i] = ALPHABET[(x & 31) as usize];
        x >>= 5;
    }
    let c = (n % CHECK_MOD) as usize;
    d[26] = ALPHABET[c >> 5];
    d[27] = ALPHABET[c & 31];
    let mut s = String::with_capacity(DIGITS + 6);
    for (i, ch) in d.iter().enumerate() {
        if i > 0 && i % 4 == 0 {
            s.push('-');
        }
        s.push(*ch as char);
    }
    d.zeroize();
    s
}

/// Reads a typed code (§ 5.2).
pub fn decode(typed: &str) -> Result<CodeSecret> {
    if !typed.is_ascii() {
        return Err(VaultError::BadCodeFormat);
    }
    let mut vals = [0u8; DIGITS];
    let mut count = 0usize;
    for b in typed.bytes() {
        let c = b.to_ascii_uppercase();
        if c == b'-' || c == b' ' {
            continue;
        }
        let c = match c {
            b'O' => b'0',
            b'I' | b'L' => b'1',
            other => other,
        };
        let Some(v) = ALPHABET.iter().position(|&a| a == c) else {
            vals.zeroize();
            return Err(VaultError::BadCodeFormat);
        };
        if count == DIGITS {
            vals.zeroize();
            return Err(VaultError::BadCodeFormat);
        }
        vals[count] = v as u8;
        count += 1;
    }
    if count != DIGITS {
        vals.zeroize();
        return Err(VaultError::BadCodeFormat);
    }
    if vals[0] > 7 {
        vals.zeroize();
        return Err(VaultError::NoncanonicalCode);
    }
    let mut n: u128 = 0;
    for &v in &vals[..26] {
        n = (n << 5) | v as u128;
    }
    let check = ((vals[26] as u128) << 5) | vals[27] as u128;
    vals.zeroize();
    if check != n % CHECK_MOD {
        return Err(VaultError::BadCodeCheck);
    }
    Ok(CodeSecret(n.to_be_bytes()))
}

// ---------------------------------------------------------------- ESCW (§ 5.3, § 5.4)

pub const MAGIC: &[u8; 4] = b"ESCW";
pub const RECORD_LEN: usize = 120;
pub const Q_LEN: usize = 28;

fn q_of(vault_id: &VaultId, generation: u32) -> [u8; Q_LEN] {
    let mut q = [0u8; Q_LEN];
    q[..4].copy_from_slice(MAGIC);
    q[4] = 1;
    q[8..24].copy_from_slice(vault_id);
    q[24..28].copy_from_slice(&generation.to_be_bytes());
    q
}

pub(crate) struct CodeKeys {
    pub wrap_key: Key32,
    pub commit: Key32,
    pub unlock_proof: Key32,
}

pub(crate) fn derive_code_keys(secret: &CodeSecret, q: &[u8]) -> CodeKeys {
    CodeKeys {
        wrap_key: kdf(&secret.0, label::CODE_WRAP_KEY, q),
        commit: kdf(&secret.0, label::CODE_WRAP_COMMIT, q),
        unlock_proof: kdf(&secret.0, label::CODE_UNLOCK_PROOF, q),
    }
}

/// The unlock proof for the code route.
pub fn code_unlock_proof(secret: &CodeSecret, vault_id: &VaultId, generation: u32) -> Key32 {
    derive_code_keys(secret, &q_of(vault_id, generation)).unlock_proof
}

pub(crate) fn seal_code_wrap_with(
    secret: &CodeSecret,
    vault_id: &VaultId,
    generation: u32,
    vk: &Key32,
    iv: &[u8; IV_LEN],
) -> (Vec<u8>, Key32) {
    let q = q_of(vault_id, generation);
    let keys = derive_code_keys(secret, &q);
    let mut r = Vec::with_capacity(RECORD_LEN);
    r.extend_from_slice(&q);
    r.extend_from_slice(keys.commit.as_bytes());
    r.extend_from_slice(iv);
    r.extend_from_slice(&gcm::seal(&keys.wrap_key, iv, vk.as_bytes(), &q));
    (r, keys.unlock_proof)
}

/// A code wrap of one generation's VK (§ 5.3). Returns the record and its unlock proof.
pub fn seal_code_wrap(secret: &CodeSecret, vault_id: &VaultId, generation: u32, vk: &Key32) -> Result<(Vec<u8>, Key32)> {
    Ok(seal_code_wrap_with(secret, vault_id, generation, vk, &rng::bytes::<IV_LEN>()?))
}

/// Opens a code wrap with a typed code, § 5.4 in order.
pub fn open_code_wrap(record: &[u8], typed: &str, expect_vault: &VaultId, min_generation: u32) -> Result<Unlocked> {
    let secret = decode(typed)?; // 1
    open_code_wrap_secret(record, &secret, expect_vault, min_generation)
}

/// § 5.4 steps 2–6 for a code already read.
pub fn open_code_wrap_secret(record: &[u8], secret: &CodeSecret, expect_vault: &VaultId, min_generation: u32) -> Result<Unlocked> {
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
    if record.len() != RECORD_LEN || record[5..8] != [0, 0, 0] {
        return Err(VaultError::BadRecord);
    }
    if !ct_eq(&record[8..24], expect_vault) {
        return Err(VaultError::WrongVault);
    }
    let generation = read_u32(record, 24);
    if generation < min_generation {
        return Err(VaultError::OldGeneration);
    }
    let q = &record[..Q_LEN];
    let keys = derive_code_keys(secret, q);
    if !ct_eq(keys.commit.as_bytes(), &record[28..60]) {
        return Err(VaultError::WrongCode);
    }
    let mut iv = [0u8; IV_LEN];
    iv.copy_from_slice(&record[60..72]);
    let vk = gcm::open_key(&keys.wrap_key, &iv, &record[72..120], q)?;
    Ok(Unlocked { generation, vk })
}
