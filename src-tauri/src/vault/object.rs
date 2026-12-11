//! Objects (`ESV1`, § 6): the 216-byte header, the padded stream, the DK wrap and the chunks.

use zeroize::Zeroizing;

use super::bytes::{ct_eq, read_u32, read_u64};
use super::gcm::{self, IV_LEN, TAG_LEN};
use super::kdf::{kdf, label, sha256, Kind};
use super::padme::padme;
use super::{rng, Key32, ObjectId, Result, VaultError, VaultKeys};

pub const MAGIC: &[u8; 4] = b"ESV1";
pub const VERSION: u8 = 1;
pub const CHUNK_SHIFT: u8 = 16;
pub const HEADER_LEN: usize = 216;
/// `P` = header bytes 0–60 (§ 6.1).
pub const P_LEN: usize = 60;
pub const CHUNK_LEN: usize = 1 << CHUNK_SHIFT;
pub const FULL_SEALED_CHUNK: usize = CHUNK_LEN + TAG_LEN;
/// 25 MiB of document per object (§ 6.6).
pub const MAX_DOC: u64 = 26_214_400;

/// `maxBody = padme(8 + MAX_DOC) + 16 × ceil(padme(8 + MAX_DOC) / 65,536)` (§ 6.6).
pub fn max_body() -> u64 {
    let s = padme(8 + MAX_DOC);
    s + TAG_LEN as u64 * s.div_ceil(CHUNK_LEN as u64)
}

// Header offsets (§ 6.1).
const O_KIND: usize = 5;
const O_SHIFT: usize = 6;
const O_RESERVED: usize = 7;
const O_VAULT: usize = 8;
const O_OBJECT: usize = 24;
const O_GEN: usize = 56;
const O_DK_COMMIT: usize = 60;
const O_DK_IV: usize = 92;
const O_DK_SEALED: usize = 104;
const O_N: usize = 152;
const O_UPLOAD_COMMIT: usize = 184;

/// The generation an object's header claims, unauthenticated (for § 8.5's chain walk, which
/// must pick a key before it can check anything).
pub fn header_generation(object: &[u8]) -> Option<u32> {
    (object.len() >= O_GEN + 4).then(|| read_u32(object, O_GEN))
}

fn chunk_iv(i: u64, last: bool) -> [u8; IV_LEN] {
    let mut iv = [0u8; IV_LEN];
    iv[4..11].copy_from_slice(&i.to_be_bytes()[1..]); // u56(i)
    iv[11] = last as u8;
    iv
}

fn upload_context(p: &[u8], n: &[u8]) -> [u8; P_LEN + 32] {
    let mut c = [0u8; P_LEN + 32];
    c[..P_LEN].copy_from_slice(p);
    c[P_LEN..].copy_from_slice(n);
    c
}

/// Steps 1–10 of § 6.5: everything that costs no cryptography.
fn check_header(object: &[u8], keys: &VaultKeys, kind: Kind, object_id: &ObjectId) -> Result<()> {
    if object.len() < 8 {
        return Err(VaultError::Truncated);
    }
    if &object[..4] != MAGIC {
        return Err(VaultError::BadMagic);
    }
    match object[4] {
        0 => return Err(VaultError::BadVersion),
        VERSION => {}
        _ => return Err(VaultError::NewerVersion),
    }
    if object.len() < HEADER_LEN + TAG_LEN + 1 {
        return Err(VaultError::Truncated);
    }
    let Some(found_kind) = Kind::from_byte(object[O_KIND]) else {
        return Err(VaultError::BadHeader);
    };
    if object[O_SHIFT] != CHUNK_SHIFT || object[O_RESERVED] != 0 {
        return Err(VaultError::BadHeader);
    }
    if found_kind != kind {
        return Err(VaultError::WrongKind);
    }
    if !ct_eq(&object[O_VAULT..O_OBJECT], &keys.vault_id) {
        return Err(VaultError::WrongVault);
    }
    if !ct_eq(&object[O_OBJECT..O_GEN], object_id) {
        return Err(VaultError::WrongObject);
    }
    let g = read_u32(object, O_GEN);
    if g < keys.min_generation || g < keys.generation {
        return Err(VaultError::OldGeneration);
    }
    if g > keys.generation {
        return Err(VaultError::UnknownGeneration);
    }
    let body = (object.len() - HEADER_LEN) as u64;
    if body > max_body() {
        return Err(VaultError::TooLarge);
    }
    let n = body.div_ceil(FULL_SEALED_CHUNK as u64);
    let last = body - (n - 1) * FULL_SEALED_CHUNK as u64;
    if last < TAG_LEN as u64 + 1 {
        return Err(VaultError::EmptyLastChunk);
    }
    Ok(())
}

/// Step 11: check the DK wrap's commitment, then open DK. `header` is at least 152 bytes.
pub(crate) fn open_dk(header: &[u8], vk: &Key32) -> Result<Key32> {
    let p = &header[..P_LEN];
    let commit = kdf(vk.as_bytes(), label::DK_WRAP_COMMIT, p);
    if !ct_eq(commit.as_bytes(), &header[O_DK_COMMIT..O_DK_IV]) {
        return Err(VaultError::CommitMismatch);
    }
    let wrap_key = kdf(vk.as_bytes(), label::DK_WRAP_KEY, p);
    let mut iv = [0u8; IV_LEN];
    iv.copy_from_slice(&header[O_DK_IV..O_DK_SEALED]);
    gcm::open_key(&wrap_key, &iv, &header[O_DK_SEALED..O_N], p)
}

/// Reads an object (§ 6.5, steps in order) and returns the document bytes. `object_id` is
/// what the caller computed from the key name (or the index id) with the VK and generation
/// it holds. No plaintext is returned unless every chunk and the framing passed.
pub fn open_object(object: &[u8], keys: &VaultKeys, kind: Kind, object_id: &ObjectId) -> Result<Vec<u8>> {
    check_header(object, keys, kind, object_id)?;
    let header = &object[..HEADER_LEN];
    let p = &header[..P_LEN];

    let dk = open_dk(header, &keys.vk)?; // 11

    let ctx = upload_context(p, &header[O_N..O_UPLOAD_COMMIT]);
    let upload_commit = kdf(dk.as_bytes(), label::UPLOAD_COMMIT, &ctx);
    if !ct_eq(upload_commit.as_bytes(), &header[O_UPLOAD_COMMIT..HEADER_LEN]) {
        return Err(VaultError::CommitMismatch); // 12
    }

    // 13: every chunk, the last-chunk flag only on the last.
    let upload_key = kdf(dk.as_bytes(), label::UPLOAD_KEY, &ctx);
    let aad = sha256(header);
    let body = &object[HEADER_LEN..];
    let n = body.len().div_ceil(FULL_SEALED_CHUNK);
    let mut stream = Zeroizing::new(Vec::with_capacity(body.len() - n * TAG_LEN));
    for (i, chunk) in body.chunks(FULL_SEALED_CHUNK).enumerate() {
        let iv = chunk_iv(i as u64, i == n - 1);
        gcm::open_into(&upload_key, &iv, chunk, &aad, &mut stream)?;
    }

    // 14: framing. A stream too short to hold `L` has its length pointing past the end.
    if stream.len() < 8 {
        return Err(VaultError::BadLength);
    }
    let l = read_u64(&stream, 0);
    if l > (stream.len() - 8) as u64 {
        return Err(VaultError::BadLength);
    }
    if l > MAX_DOC {
        return Err(VaultError::TooLarge);
    }
    let l = l as usize;
    if stream.len() as u64 != padme(8 + l as u64) || stream[8 + l..].iter().any(|&b| b != 0) {
        return Err(VaultError::BadPadding);
    }
    let mut doc = std::mem::take(&mut *stream);
    doc.drain(..8);
    doc.truncate(l);
    Ok(doc)
}

/// The DK wrap of a new object, or one copied byte for byte from an earlier upload (§ 6.3).
pub(crate) enum DkWrap {
    New { iv: [u8; IV_LEN] },
    Copy([u8; O_N - O_DK_COMMIT]),
}

/// Seals with every random value given (the vectors and tests). Use [`seal_object`].
pub(crate) fn seal_object_with(
    keys: &VaultKeys,
    kind: Kind,
    object_id: &ObjectId,
    document: &[u8],
    dk: &Key32,
    dk_wrap: DkWrap,
    n: &[u8; 32],
) -> Result<Vec<u8>> {
    if document.len() as u64 > MAX_DOC {
        return Err(VaultError::TooLarge);
    }
    let l = document.len() as u64;
    let stream_len = padme(8 + l) as usize;

    let mut header = [0u8; HEADER_LEN];
    header[..4].copy_from_slice(MAGIC);
    header[4] = VERSION;
    header[O_KIND] = kind as u8;
    header[O_SHIFT] = CHUNK_SHIFT;
    header[O_VAULT..O_OBJECT].copy_from_slice(&keys.vault_id);
    header[O_OBJECT..O_GEN].copy_from_slice(object_id);
    header[O_GEN..O_DK_COMMIT].copy_from_slice(&keys.generation.to_be_bytes());
    match dk_wrap {
        DkWrap::Copy(bytes) => header[O_DK_COMMIT..O_N].copy_from_slice(&bytes),
        DkWrap::New { iv } => {
            let p = header[..P_LEN].to_vec();
            let commit = kdf(keys.vk.as_bytes(), label::DK_WRAP_COMMIT, &p);
            let wrap_key = kdf(keys.vk.as_bytes(), label::DK_WRAP_KEY, &p);
            header[O_DK_COMMIT..O_DK_IV].copy_from_slice(commit.as_bytes());
            header[O_DK_IV..O_DK_SEALED].copy_from_slice(&iv);
            header[O_DK_SEALED..O_N].copy_from_slice(&gcm::seal(&wrap_key, &iv, dk.as_bytes(), &p));
        }
    }
    header[O_N..O_UPLOAD_COMMIT].copy_from_slice(n);
    let ctx = upload_context(&header[..P_LEN], n);
    header[O_UPLOAD_COMMIT..].copy_from_slice(kdf(dk.as_bytes(), label::UPLOAD_COMMIT, &ctx).as_bytes());

    let mut stream = Zeroizing::new(vec![0u8; stream_len]);
    stream[..8].copy_from_slice(&l.to_be_bytes());
    stream[8..8 + document.len()].copy_from_slice(document);

    let upload_key = kdf(dk.as_bytes(), label::UPLOAD_KEY, &ctx);
    let aad = sha256(&header);
    let chunks = stream_len.div_ceil(CHUNK_LEN);
    let mut out = Vec::with_capacity(HEADER_LEN + stream_len + chunks * TAG_LEN);
    out.extend_from_slice(&header);
    for (i, chunk) in stream.chunks(CHUNK_LEN).enumerate() {
        out.extend_from_slice(&gcm::seal(&upload_key, &chunk_iv(i as u64, i == chunks - 1), chunk, &aad));
    }
    Ok(out)
}

/// Seals a document into a new object (§ 6.1–6.4) with fresh randomness from the OS.
///
/// `previous` is the object of the upload the accepted index lists for this key, when there
/// is one: its DK wrap is checked (it must open with this VK, for this vault, object, kind
/// and generation) and copied byte for byte (§ 6.3). Without it the object gets a new DK.
/// Every upload gets a fresh 32-byte `N` (§ 6.4).
pub fn seal_object(
    keys: &VaultKeys,
    kind: Kind,
    object_id: &ObjectId,
    document: &[u8],
    previous: Option<&[u8]>,
) -> Result<Vec<u8>> {
    let n = rng::bytes::<32>()?;
    match previous {
        Some(prev) => {
            check_header(prev, keys, kind, object_id)?;
            let dk = open_dk(&prev[..HEADER_LEN], &keys.vk)?;
            let mut wrap = [0u8; O_N - O_DK_COMMIT];
            wrap.copy_from_slice(&prev[O_DK_COMMIT..O_N]);
            seal_object_with(keys, kind, object_id, document, &dk, DkWrap::Copy(wrap), &n)
        }
        None => {
            let dk = Key32(rng::bytes::<32>()?);
            let iv = rng::bytes::<IV_LEN>()?;
            seal_object_with(keys, kind, object_id, document, &dk, DkWrap::New { iv }, &n)
        }
    }
}
