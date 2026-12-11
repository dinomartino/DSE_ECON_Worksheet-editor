/**
 * Where `lqStyle.json` and `lqCases.json` came from. Written by `scripts/sync-lq-style.mjs`; never by hand.
 * `lqStyle.json` = the dse-econ-wording skill's `house-style.json` → `lq` (HKDSE Paper 2, measured by the skill);
 * `lqCases.json` = its `tools/lq-cases.json` (cases and the skill's own answers, which the port must match).
 */
export const LQ_STYLE_SOURCE = {
  skill: 'dse-econ-wording',
  version: '0.2.1',
  commit: 'c95c529572727f59a3b4b4ac94d9b7061ad56c69',
  /** The `LQ_STYLE_PROFILE_VERSION` this data was synced under: new data needs a new version. */
  profileVersion: 1,
  sha256: {
    style: 'c0f8f1384910e697487ca2a3f19e004cd39fbcaab33dcd9856151e02ac7a700e',
    cases: 'd552865c7162c3df791709e11f855b515ed7f04b810a8b2f224d8dead6495155',
  },
} as const;
