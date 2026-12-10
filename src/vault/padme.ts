/**
 * Padmé padding sizes (docs/design/encrypted-cloud.md § 6.2; Nikitin et al., PETS 2019, Algorithm 1).
 *   E = floor(log2 X); S = floor(log2 E) + 1; z = E - S; m = 2^z - 1; padme(X) = (X + m) & ~m
 */
export function padme(x: number): number {
  if (!Number.isSafeInteger(x) || x < 2) throw new RangeError('padme needs an integer of at least 2');
  const e = floorLog2(x);
  const s = floorLog2(e) + 1;
  const z = e - s;
  const m = 2 ** z - 1;
  // x is far below 2^53 and m is a power of two minus one: round up to a multiple of 2^z with arithmetic.
  return Math.ceil(x / (m + 1)) * (m + 1);
}

function floorLog2(n: number): number {
  let e = 0;
  while (2 ** (e + 1) <= n) e++;
  return e;
}
