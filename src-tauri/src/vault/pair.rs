//! Adding a computer by approval: the pairing of § 11.4 (k-0864).
//!
//! N is the new computer, A the approver (it holds VK). Mentor relays every message and is
//! trusted for nothing: the teacher types code A (shown on N) on A, and code N (shown on A only
//! after code A matched) on N. N looks at nothing A sends before code N matches.
//!
//! ECDH P-256 is `ring`'s (BoringSSL's P-256, already in the app through rustls), not the
//! `p256` crate the design named: that crate's README says its curve arithmetic "has never been
//! independently audited". `ring` accepts only uncompressed keys and does the full public-key
//! validation of SP 800-56A § 5.6.2.3.3 (cofactor 1), which is the rule of § 11.4.1, and draws
//! private keys as § 11.4.1 says (32 random bytes, big-endian, redrawn unless in [1, n)).
//! Wycheproof's 355 P-256 point tests check that against the spec (`tests.rs`).
//!
//! Rules this file keeps (§ 11.4.4): every refusal ends the pairing on this computer (keys
//! dropped) except `pair_bad_code_format`, which isn't an attempt, and `pair_no_session`, which
//! changes nothing; a code is spent before it is compared; 600 s from this computer's start.
//! Private keys are `ring`'s single-use `EphemeralPrivateKey`, drawn from `ring`'s `SystemRandom`
//! (the OS source; `ring` takes no other generator outside tests); ids and IVs come from [`super::rng`]; `Z`, `S` and the bundle key are
//! [`Key32`] (zeroed on drop).

use std::time::Duration;

use ring::agreement::{self, EphemeralPrivateKey, UnparsedPublicKey, ECDH_P256};
use ring::rand::{SecureRandom, SystemRandom};
use zeroize::Zeroizing;

use super::bytes::{ct_eq, read_u32, read_u64, u32_be};
use super::gcm::{self, IV_LEN};
use super::kdf::{kdf, label, sha256};
use super::password::{self, KdfSettings};
use super::{DeviceId, Key32, Result, VaultError, VaultId};

pub const VERSION: u8 = 1;
pub const KEY_LEN: usize = 65;
pub const BUNDLE_MAGIC: &[u8; 4] = b"ESPB";
pub const BUNDLE_LEN: usize = 264;
pub const BOX_LEN: usize = 32 + IV_LEN + BUNDLE_LEN + gcm::TAG_LEN; // 324
pub const LIFETIME: Duration = Duration::from_secs(600);
const FLAG_ANCHOR: u8 = 0x01;
const FLAG_RECORD: u8 = 0x02;
const JSON_SAFE: u64 = 1 << 53;

pub type PairId = [u8; 16];
pub type PublicKey = [u8; KEY_LEN];

/// A code as six ASCII digits.
pub type Code = [u8; 6];

/// § 11.4.4 "Reading a typed code": ASCII spaces dropped, then exactly six ASCII digits.
pub fn read_code(typed: &str) -> Result<Code> {
    let mut out = [0u8; 6];
    let mut n = 0;
    for b in typed.bytes() {
        if b == b' ' {
            continue;
        }
        if !b.is_ascii_digit() || n == 6 {
            return Err(VaultError::PairBadCodeFormat);
        }
        out[n] = b;
        n += 1;
    }
    if n != 6 {
        return Err(VaultError::PairBadCodeFormat);
    }
    Ok(out)
}

pub fn code_str(c: &Code) -> String {
    c.iter().map(|&b| b as char).collect()
}

/// `C` (§ 11.4.1).
pub fn commitment(vault_id: &VaultId, generation: u32, pair_id: &PairId, new_device_id: &DeviceId, yn: &PublicKey) -> [u8; 32] {
    let mut m = Vec::with_capacity(17 + 1 + 16 + 4 + 16 + 16 + KEY_LEN);
    m.extend_from_slice(b"esv1 pair commit\0");
    m.push(VERSION);
    m.extend_from_slice(vault_id);
    m.extend_from_slice(&u32_be(generation));
    m.extend_from_slice(pair_id);
    m.extend_from_slice(new_device_id);
    m.extend_from_slice(yn);
    sha256(&m)
}

/// `TH` (§ 11.4.1).
#[allow(clippy::too_many_arguments)]
pub fn transcript(
    vault_id: &VaultId,
    generation: u32,
    pair_id: &PairId,
    new_device_id: &DeviceId,
    c: &[u8; 32],
    ya: &PublicKey,
    approver_device_id: &DeviceId,
    yn: &PublicKey,
) -> [u8; 32] {
    let mut m = Vec::with_capacity(21 + 231);
    m.extend_from_slice(b"esv1 pair transcript\0");
    m.push(VERSION);
    m.extend_from_slice(vault_id);
    m.extend_from_slice(&u32_be(generation));
    m.extend_from_slice(pair_id);
    m.extend_from_slice(new_device_id);
    m.extend_from_slice(c);
    m.extend_from_slice(ya);
    m.extend_from_slice(approver_device_id);
    m.extend_from_slice(yn);
    debug_assert_eq!(m.len(), 21 + 1 + 16 + 4 + 16 + 16 + 32 + 65 + 16 + 65);
    sha256(&m)
}

fn six_digits(b: &[u8]) -> Code {
    let mut n = read_u64(b, 0) % 1_000_000;
    let mut out = [b'0'; 6];
    for i in (0..6).rev() {
        out[i] = b'0' + (n % 10) as u8;
        n /= 10;
    }
    out
}

/// `(code A, code N)` from `S = KDF(Z, "pair code", TH)`.
pub fn codes(z: &Key32, th: &[u8; 32]) -> (Code, Code) {
    let s = kdf(z.as_bytes(), label::PAIR_CODE, th);
    (six_digits(&s.as_bytes()[0..8]), six_digits(&s.as_bytes()[8..16]))
}

/// A fresh ephemeral key pair from `rng` (`ring` draws as § 11.4.1 says).
fn new_key(rng: &dyn SecureRandom) -> Result<(EphemeralPrivateKey, PublicKey)> {
    let key = EphemeralPrivateKey::generate(&ECDH_P256, rng).map_err(|_| VaultError::System)?;
    let public = key.compute_public_key().map_err(|_| VaultError::System)?;
    let public: PublicKey = public.as_ref().try_into().map_err(|_| VaultError::System)?;
    Ok((key, public))
}

/// ECC CDH with `peer` (§ 11.4.1): 65 bytes, 0x04, then `ring`'s full validation. Consumes the
/// key, so a pairing can agree once. Anything refused is `pair_bad_point`.
pub(crate) fn agree(key: EphemeralPrivateKey, peer: &[u8]) -> Result<Key32> {
    if peer.len() != KEY_LEN || peer[0] != 0x04 {
        return Err(VaultError::PairBadPoint);
    }
    agreement::agree_ephemeral(key, &UnparsedPublicKey::new(&ECDH_P256, peer), |z| {
        let mut out = Key32([0u8; 32]);
        out.0.copy_from_slice(z);
        out
    })
    .map_err(|_| VaultError::PairBadPoint)
}

/// What the approver puts in the bundle besides VK (§ 11.4.2).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Anchor {
    pub revision: u64,
    pub sha256: [u8; 32],
}

/// An opened bundle.
#[derive(Debug)]
pub struct Bundle {
    pub vault_id: VaultId,
    pub generation: u32,
    pub vk: Key32,
    pub anchor: Option<Anchor>,
    pub record: Option<Vec<u8>>,
}

pub fn build_bundle(vault_id: &VaultId, generation: u32, vk: &Key32, anchor: Option<&Anchor>, record: Option<&[u8]>) -> Zeroizing<Vec<u8>> {
    let mut b = Zeroizing::new(Vec::with_capacity(BUNDLE_LEN));
    b.extend_from_slice(BUNDLE_MAGIC);
    b.push(VERSION);
    b.push(if anchor.is_some() { FLAG_ANCHOR } else { 0 } | if record.is_some() { FLAG_RECORD } else { 0 });
    b.extend_from_slice(&[0, 0]);
    b.extend_from_slice(vault_id);
    b.extend_from_slice(&u32_be(generation));
    b.extend_from_slice(vk.as_bytes());
    match anchor {
        Some(a) => {
            b.extend_from_slice(&a.revision.to_be_bytes());
            b.extend_from_slice(&a.sha256);
        }
        None => b.extend_from_slice(&[0u8; 40]),
    }
    match record {
        Some(r) => {
            assert_eq!(r.len(), password::RECORD_LEN, "a password record is 164 bytes");
            b.extend_from_slice(r);
        }
        None => b.extend_from_slice(&[0u8; password::RECORD_LEN]),
    }
    debug_assert_eq!(b.len(), BUNDLE_LEN);
    b
}

pub(crate) fn seal_box(z: &Key32, th: &[u8; 32], bundle: &[u8], iv: &[u8; IV_LEN]) -> Vec<u8> {
    let mut out = Vec::with_capacity(BOX_LEN);
    out.extend_from_slice(kdf(z.as_bytes(), label::PAIR_BUNDLE_COMMIT, th).as_bytes());
    out.extend_from_slice(iv);
    out.extend_from_slice(&gcm::seal(&kdf(z.as_bytes(), label::PAIR_BUNDLE_KEY, th), iv, bundle, th));
    out
}

/// The bundle's password record: exactly an `ESPW` of this vault and generation with settings
/// within § 4.3; any fault is `pair_bad_bundle` (§ 11.4.4).
fn check_record(r: &[u8], vault_id: &VaultId, generation: u32) -> Result<()> {
    let ok = &r[0..4] == password::MAGIC
        && r[4] == 1
        && r[5] == 1
        && r[6..8] == [0, 0]
        && ct_eq(&r[8..24], vault_id)
        && read_u32(r, 24) == generation
        && password::check_settings(KdfSettings { memory_kib: read_u32(r, 28), passes: read_u32(r, 32), lanes: read_u32(r, 36) }).is_ok();
    if ok {
        Ok(())
    } else {
        Err(VaultError::PairBadBundle)
    }
}

/// § 11.4.4 "Receive", after the box's length, in order.
pub(crate) fn open_box(z: &Key32, th: &[u8; 32], sealed: &[u8], vault_id: &VaultId, generation: u32) -> Result<Bundle> {
    if sealed.len() != BOX_LEN {
        return Err(VaultError::BadRecord);
    }
    if !ct_eq(&sealed[0..32], kdf(z.as_bytes(), label::PAIR_BUNDLE_COMMIT, th).as_bytes()) {
        return Err(VaultError::CommitMismatch);
    }
    let iv: [u8; IV_LEN] = sealed[32..44].try_into().expect("12 bytes");
    let b = Zeroizing::new(gcm::open(&kdf(z.as_bytes(), label::PAIR_BUNDLE_KEY, th), &iv, &sealed[44..], th)?);
    if &b[0..4] != BUNDLE_MAGIC {
        return Err(VaultError::BadMagic);
    }
    if b[4] == 0 {
        return Err(VaultError::BadVersion);
    }
    if b[4] > VERSION {
        return Err(VaultError::NewerVersion);
    }
    let flags = b[5];
    if b[6..8] != [0, 0] || flags & !(FLAG_ANCHOR | FLAG_RECORD) != 0 {
        return Err(VaultError::BadRecord);
    }
    if !ct_eq(&b[8..24], vault_id) {
        return Err(VaultError::WrongVault);
    }
    if read_u32(&b, 24) != generation {
        return Err(VaultError::PairBadBundle);
    }
    let revision = read_u64(&b, 60);
    let anchor_sha: [u8; 32] = b[68..100].try_into().expect("32 bytes");
    let anchor = if flags & FLAG_ANCHOR != 0 {
        if !(1..JSON_SAFE).contains(&revision) {
            return Err(VaultError::PairBadBundle);
        }
        Some(Anchor { revision, sha256: anchor_sha })
    } else {
        if revision != 0 || anchor_sha != [0u8; 32] {
            return Err(VaultError::PairBadBundle);
        }
        None
    };
    let rec = &b[100..BUNDLE_LEN];
    let record = if flags & FLAG_RECORD != 0 {
        check_record(rec, vault_id, generation)?;
        Some(rec.to_vec())
    } else {
        if rec.iter().any(|&x| x != 0) {
            return Err(VaultError::PairBadBundle);
        }
        None
    };
    let mut vk = Key32([0u8; 32]);
    vk.0.copy_from_slice(&b[28..60]);
    Ok(Bundle { vault_id: *vault_id, generation, vk, anchor, record })
}

fn live(elapsed: Duration) -> Result<()> {
    if elapsed >= LIFETIME {
        Err(VaultError::PairExpired)
    } else {
        Ok(())
    }
}

// ---------------------------------------------------------------- the new computer

enum NewStep {
    Begun(EphemeralPrivateKey),
    Revealed { z: Key32, th: [u8; 32], code_n: Code },
    CodeOk { z: Key32, th: [u8; 32] },
    Ended,
}

/// The new computer's side. Its clock starts when it is made (making the request).
pub struct PairNew {
    pub vault_id: VaultId,
    pub generation: u32,
    pub pair_id: PairId,
    pub new_device_id: DeviceId,
    pub yn: PublicKey,
    pub commitment: [u8; 32],
    step: NewStep,
}

impl PairNew {
    /// A new request: random `pairId`, `newDeviceId` and key pair from the OS.
    pub fn begin(vault_id: VaultId, generation: u32) -> Result<PairNew> {
        let pair_id: PairId = super::rng::bytes()?;
        let dev: DeviceId = super::rng::bytes()?;
        Self::begin_with(vault_id, generation, pair_id, dev, &SystemRandom::new())
    }

    pub(crate) fn begin_with(vault_id: VaultId, generation: u32, pair_id: PairId, new_device_id: DeviceId, rng: &dyn SecureRandom) -> Result<PairNew> {
        let (key, yn) = new_key(rng)?;
        let commitment = commitment(&vault_id, generation, &pair_id, &new_device_id, &yn);
        Ok(PairNew { vault_id, generation, pair_id, new_device_id, yn, commitment, step: NewStep::Begun(key) })
    }

    /// § 11.4.4 "Reveal": the approver's answer → code A to show.
    pub fn reveal(&mut self, ya: &[u8], approver_device_id: &[u8], elapsed: Duration) -> Result<Code> {
        if !matches!(self.step, NewStep::Begun(_)) {
            return Err(VaultError::PairNoSession);
        }
        let NewStep::Begun(key) = std::mem::replace(&mut self.step, NewStep::Ended) else { unreachable!() };
        live(elapsed)?;
        let z = agree(key, ya)?;
        let ya: PublicKey = ya.try_into().map_err(|_| VaultError::PairBadPoint)?;
        if ct_eq(&ya, &self.yn) {
            return Err(VaultError::PairBadPoint);
        }
        let approver: DeviceId = approver_device_id.try_into().map_err(|_| VaultError::BadRecord)?;
        let th = transcript(&self.vault_id, self.generation, &self.pair_id, &self.new_device_id, &self.commitment, &ya, &approver, &self.yn);
        let (code_a, code_n) = codes(&z, &th);
        self.step = NewStep::Revealed { z, th, code_n };
        Ok(code_a)
    }

    /// § 11.4.4 "Check the code": code N, one attempt, spent before it is compared.
    pub fn check_code(&mut self, typed: &str, elapsed: Duration) -> Result<()> {
        let typed = read_code(typed)?;
        if !matches!(self.step, NewStep::Revealed { .. }) {
            return Err(VaultError::PairNoSession);
        }
        let NewStep::Revealed { z, th, code_n } = std::mem::replace(&mut self.step, NewStep::Ended) else { unreachable!() };
        live(elapsed)?;
        if !ct_eq(&typed, &code_n) {
            return Err(VaultError::PairWrongCode);
        }
        self.step = NewStep::CodeOk { z, th };
        Ok(())
    }

    /// § 11.4.4 "Receive": only after code N matched. The pairing ends either way.
    pub fn receive(&mut self, sealed: &[u8], elapsed: Duration) -> Result<Bundle> {
        if !matches!(self.step, NewStep::CodeOk { .. }) {
            return Err(VaultError::PairNoSession);
        }
        let NewStep::CodeOk { z, th } = std::mem::replace(&mut self.step, NewStep::Ended) else { unreachable!() };
        live(elapsed)?;
        open_box(&z, &th, sealed, &self.vault_id, self.generation)
    }

    /// Ends the pairing (cancel, or the request went away).
    pub fn end(&mut self) {
        self.step = NewStep::Ended;
    }

    #[cfg(test)]
    pub(crate) fn transcript_and_z(&self) -> Option<([u8; 32], [u8; 32])> {
        match &self.step {
            NewStep::Revealed { z, th, .. } | NewStep::CodeOk { z, th } => Some((*th, *z.as_bytes())),
            _ => None,
        }
    }
}

// ---------------------------------------------------------------- the approver

enum ApproverStep {
    Idle,
    Answered(EphemeralPrivateKey),
    Revealed { z: Key32, th: [u8; 32], code_a: Code, code_n: Code },
    Ended,
}

struct Answered {
    pair_id: PairId,
    new_device_id: DeviceId,
    commitment: [u8; 32],
    ya: PublicKey,
}

/// A request as the approver read it from Mentor (§ 11.4.3 step 2).
pub struct Request<'a> {
    pub pair_id: &'a [u8],
    pub vault_id: &'a [u8],
    pub generation: u32,
    pub new_device_id: &'a [u8],
    pub commitment: &'a [u8],
}

/// The approver's side: a set-up computer holding the vault at `generation`. One pairing at a
/// time; [`PairApprover::answer`] ends any earlier one first, even when it is refused. VK is
/// not kept here: [`PairApprover::approve`] takes it.
pub struct PairApprover {
    vault_id: VaultId,
    generation: u32,
    device_id: DeviceId,
    answered: Option<Answered>,
    step: ApproverStep,
}

impl PairApprover {
    pub fn new(vault_id: VaultId, generation: u32, device_id: DeviceId) -> PairApprover {
        PairApprover { vault_id, generation, device_id, answered: None, step: ApproverStep::Idle }
    }

    pub fn generation(&self) -> u32 {
        self.generation
    }

    /// The pairing this computer answered, while it is open.
    pub fn pair_id(&self) -> Option<&PairId> {
        match self.step {
            ApproverStep::Answered(_) | ApproverStep::Revealed { .. } => self.answered.as_ref().map(|a| &a.pair_id),
            _ => None,
        }
    }

    /// § 11.4.4 "Answer": starts this side's clock (the caller's) and returns `Ya`. The
    /// request's fields are kept and never read again.
    pub fn answer(&mut self, req: &Request) -> Result<PublicKey> {
        self.answer_with(req, &SystemRandom::new())
    }

    pub(crate) fn answer_with(&mut self, req: &Request, rng: &dyn SecureRandom) -> Result<PublicKey> {
        self.step = ApproverStep::Ended;
        self.answered = None;
        let (Ok(pair_id), Ok(vault_id), Ok(new_device_id), Ok(commitment)) = (
            PairId::try_from(req.pair_id),
            VaultId::try_from(req.vault_id),
            DeviceId::try_from(req.new_device_id),
            <[u8; 32]>::try_from(req.commitment),
        ) else {
            return Err(VaultError::BadRecord);
        };
        if !ct_eq(&vault_id, &self.vault_id) {
            return Err(VaultError::WrongVault);
        }
        if req.generation < self.generation {
            return Err(VaultError::OldGeneration);
        }
        if req.generation > self.generation {
            return Err(VaultError::UnknownGeneration);
        }
        let (key, ya) = new_key(rng)?;
        self.answered = Some(Answered { pair_id, new_device_id, commitment, ya });
        self.step = ApproverStep::Answered(key);
        Ok(ya)
    }

    /// § 11.4.4 "Open the reveal": `Yn` must match the commitment, then be a valid key.
    pub fn open_reveal(&mut self, yn: &[u8], elapsed: Duration) -> Result<()> {
        if !matches!(self.step, ApproverStep::Answered(_)) {
            return Err(VaultError::PairNoSession);
        }
        let ApproverStep::Answered(key) = std::mem::replace(&mut self.step, ApproverStep::Ended) else { unreachable!() };
        live(elapsed)?;
        let Some(a) = self.answered.as_ref() else { return Err(VaultError::PairNoSession) };
        let yn: PublicKey = yn.try_into().map_err(|_| VaultError::PairBadPoint)?;
        let c = commitment(&self.vault_id, self.generation, &a.pair_id, &a.new_device_id, &yn);
        if !ct_eq(&c, &a.commitment) {
            return Err(VaultError::PairCommitMismatch);
        }
        let z = agree(key, &yn)?;
        if ct_eq(&yn, &a.ya) {
            return Err(VaultError::PairBadPoint);
        }
        let th = transcript(&self.vault_id, self.generation, &a.pair_id, &a.new_device_id, &a.commitment, &a.ya, &self.device_id, &yn);
        let (code_a, code_n) = codes(&z, &th);
        self.step = ApproverStep::Revealed { z, th, code_a, code_n };
        Ok(())
    }

    /// § 11.4.4 "Approve": code A, one attempt, spent before it is compared. On a match, the
    /// sealed box and code N to show. `vk` is this computer's VK of [`Self::generation`].
    pub fn approve(&mut self, typed: &str, elapsed: Duration, vk: &Key32, anchor: Option<&Anchor>, record: Option<&[u8]>) -> Result<(Vec<u8>, Code)> {
        let iv = super::rng::bytes::<IV_LEN>()?;
        self.approve_with(typed, elapsed, vk, anchor, record, &iv)
    }

    pub(crate) fn approve_with(&mut self, typed: &str, elapsed: Duration, vk: &Key32, anchor: Option<&Anchor>, record: Option<&[u8]>, iv: &[u8; IV_LEN]) -> Result<(Vec<u8>, Code)> {
        let typed = read_code(typed)?;
        if !matches!(self.step, ApproverStep::Revealed { .. }) {
            return Err(VaultError::PairNoSession);
        }
        let ApproverStep::Revealed { z, th, code_a, code_n } = std::mem::replace(&mut self.step, ApproverStep::Ended) else { unreachable!() };
        live(elapsed)?;
        if !ct_eq(&typed, &code_a) {
            return Err(VaultError::PairWrongCode);
        }
        let bundle = build_bundle(&self.vault_id, self.generation, vk, anchor, record);
        Ok((seal_box(&z, &th, &bundle, iv), code_n))
    }

    /// Ends the pairing (cancel, or the other side went away).
    pub fn end(&mut self) {
        self.step = ApproverStep::Ended;
        self.answered = None;
    }

    #[cfg(test)]
    pub(crate) fn code_a(&self) -> Option<Code> {
        match &self.step {
            ApproverStep::Revealed { code_a, .. } => Some(*code_a),
            _ => None,
        }
    }
}
