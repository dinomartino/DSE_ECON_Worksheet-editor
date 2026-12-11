/**
 * The HKDSE Economics Paper 2 long-question house style (k-0837): the dse-econ-wording skill's
 * measurement, a fixed prompt block for every AI call that writes or improves a long question,
 * and the deterministic check of the same rules (a port of the skill's, pinned by `lqCases.json`). The MC counterpart is `src/dseStyle`.
 */
export { LQ_STYLE, LQ_BAND_MIN_PARTS, type LqCommand, type LqCommandId, type LqStyleData, type LqTemplate } from './data';
export { LQ_STYLE_MARKER, LQ_STYLE_PROFILE, LQ_STYLE_PROFILE_VERSION, buildLqStyleProfile, lqTemplates } from './profile';
export { LQ_STYLE_SOURCE } from './source';
export { commandsOf, countWords, pointsAsked, instructions, plainOf, POINTS_EN, POINTS_ZH } from './commands';
export {
  checkLqStyle,
  leafParts,
  labelsInOrder,
  partCommand,
  showLabel,
  allTexts,
  LQ_FROM_MC,
  type LqFindingId,
  type LqStyleBlock,
  type LqStyleFinding,
  type LqStylePart,
  type LqStyleQuestion,
} from './check';
export { lqStyleQuestionOf } from './adapt';
export { LQ_STYLE_MESSAGES, LQ_STYLE_WORDS, type LqStyleMessages } from './messages';
export { lqFindingText } from './findingText';
