/**
 * Where `lqStyle.json` and `lqCases.json` came from. Written by `scripts/sync-lq-style.mjs`; never by hand.
 * `lqStyle.json` = the dse-econ-wording skill's `house-style.json` → `lq` (HKDSE Paper 2, measured by the skill);
 * `lqCases.json` = its `tools/lq-cases.json` (cases and the skill's own answers, which the port must match).
 */
export const LQ_STYLE_SOURCE = {
  skill: 'dse-econ-wording',
  version: '0.2.2',
  commit: 'b1f5d86367c57efb49f6feb097b3b4b9159cd23e',
  /** The `LQ_STYLE_PROFILE_VERSION` this data was synced under: new data needs a new version. */
  profileVersion: 1,
  sha256: {
    style: 'c0f8f1384910e697487ca2a3f19e004cd39fbcaab33dcd9856151e02ac7a700e',
    cases: 'd5b081d2a239d59b6bb6e5cc3d377584110766e65970f5feec8fbad05f1b5f39',
  },
} as const;
