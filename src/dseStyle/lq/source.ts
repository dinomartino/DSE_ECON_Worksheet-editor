/**
 * Where `lqStyle.json` and `lqCases.json` came from. Written by `scripts/sync-lq-style.mjs`; never by hand.
 * `lqStyle.json` = the dse-econ-wording skill's `house-style.json` → `lq` (HKDSE Paper 2, measured by the skill);
 * `lqCases.json` = its `tools/lq-cases.json` (cases and the skill's own answers, which the port must match).
 */
export const LQ_STYLE_SOURCE = {
  skill: 'dse-econ-wording',
  version: '0.2.3',
  commit: '879c9121a7c79f222910234ddb9d118cd0c04049',
  /** The `LQ_STYLE_PROFILE_VERSION` this data was synced under: new data needs a new version. */
  profileVersion: 1,
  sha256: {
    style: 'c0f8f1384910e697487ca2a3f19e004cd39fbcaab33dcd9856151e02ac7a700e',
    cases: '30640ec2140422b1cce893058e072aa2b112ba1349f55efdacce4764e656912a',
  },
} as const;
