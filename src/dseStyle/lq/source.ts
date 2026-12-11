/**
 * Where `lqStyle.json` and `lqCases.json` came from. Written by `scripts/sync-lq-style.mjs`; never by hand.
 * `lqStyle.json` = the dse-econ-wording skill's `house-style.json` → `lq` (HKDSE Paper 2, measured by the skill);
 * `lqCases.json` = its `tools/lq-cases.json` (cases and the skill's own answers, which the port must match).
 */
export const LQ_STYLE_SOURCE = {
  skill: 'dse-econ-wording',
  version: '0.2.1',
  commit: 'be395c30589456d537b0c5badf2fd92325b239dd',
  /** The `LQ_STYLE_PROFILE_VERSION` this data was synced under: new data needs a new version. */
  profileVersion: 1,
  sha256: {
    style: 'c0f8f1384910e697487ca2a3f19e004cd39fbcaab33dcd9856151e02ac7a700e',
    cases: '0716cc1efb0e48e9929ec041696a8793b89d17bcb646956a57979b7b79789977',
  },
} as const;
