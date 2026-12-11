//! Secret key material and the keys a reader holds.

use zeroize::{Zeroize, ZeroizeOnDrop};

/// 32 secret bytes (VK, DK, PK, a derived key, a backup-code secret padded to 32 is never
/// stored here: it has its own type). Zeroed on drop, never printed.
#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct Key32(pub(crate) [u8; 32]);

impl Key32 {
    pub fn from_bytes(b: [u8; 32]) -> Self {
        Key32(b)
    }
    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl std::fmt::Debug for Key32 {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Key32(…)")
    }
}

/// What a reader holds (§ 6.5): one vault, VK for exactly one generation, and the computer's
/// minimum generation. A reader never tries another generation's key (PLAN R8).
#[derive(Clone, Debug)]
pub struct VaultKeys {
    pub vault_id: super::VaultId,
    pub generation: u32,
    pub vk: Key32,
    pub min_generation: u32,
}
