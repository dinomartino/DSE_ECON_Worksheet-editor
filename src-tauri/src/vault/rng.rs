//! The only source of keys, salts, IVs and nonces (§ 2.1, PLAN R19): the operating system's
//! random source. Nothing else: no clock, no counter, nothing derived from content.

use super::{Result, VaultError};

pub fn fill(buf: &mut [u8]) -> Result<()> {
    getrandom::fill(buf).map_err(|_| VaultError::System)
}

pub fn bytes<const N: usize>() -> Result<[u8; N]> {
    let mut b = [0u8; N];
    fill(&mut b)?;
    Ok(b)
}
