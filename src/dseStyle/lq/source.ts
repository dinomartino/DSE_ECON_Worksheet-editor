/**
 * Where `lqStyle.json` and `lqCases.json` came from. Written by `scripts/sync-lq-style.mjs`; never by hand.
 * `lqStyle.json` = the dse-econ-wording skill's `house-style.json` → `lq` (HKDSE Paper 2, measured by the skill);
 * `lqCases.json` = its `tools/lq-cases.json` (cases and the skill's own answers, which the port must match).
 */
export const LQ_STYLE_SOURCE = {
  skill: 'dse-econ-wording',
  version: '0.2.2',
  commit: '9473db59335e8cd29217782417d5a12800d417e3',
  /** The `LQ_STYLE_PROFILE_VERSION` this data was synced under: new data needs a new version. */
  profileVersion: 1,
  sha256: {
    style: 'c0f8f1384910e697487ca2a3f19e004cd39fbcaab33dcd9856151e02ac7a700e',
    cases: '20c40954547f36c5b5b5bf55649beeba1c4fc8aa1c97202e9d8f129d44954901',
  },
} as const;
