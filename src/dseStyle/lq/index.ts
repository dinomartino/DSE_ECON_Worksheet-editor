/**
 * The HKDSE Economics Paper 2 long-question house style (k-0837): the dse-econ-wording skill's
 * measurement, a fixed prompt block for every AI call that writes or improves a long question,
 * and (step 3) the deterministic check of the same rules. The MC counterpart is `src/dseStyle`.
 */
export { LQ_STYLE, LQ_BAND_MIN_PARTS, type LqCommand, type LqCommandId, type LqStyleData, type LqTemplate } from './data';
export { LQ_STYLE_MARKER, LQ_STYLE_PROFILE, LQ_STYLE_PROFILE_VERSION, buildLqStyleProfile, lqTemplates } from './profile';
export { LQ_STYLE_SOURCE } from './source';
