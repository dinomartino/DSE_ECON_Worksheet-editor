//! Padmé (§ 6.2; Nikitin et al., PETS 2019, Algorithm 1).

/// `padme(X)` for `X ≥ 2`. esv1 always calls it with `X = 8 + L ≥ 8`.
pub fn padme(x: u64) -> u64 {
    debug_assert!(x >= 2);
    let e = 63 - x.leading_zeros() as u64; // floor(log2 X)
    let s = (63 - e.leading_zeros() as u64) + 1; // floor(log2 E) + 1
    let z = e - s;
    let m = (1u64 << z) - 1;
    (x + m) & !m
}
