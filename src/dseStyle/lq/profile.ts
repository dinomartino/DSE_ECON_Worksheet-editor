import { LQ_BAND_MIN_PARTS, LQ_STYLE, type LqCommand, type LqStyleData } from './data';

/**
 * The HKDSE Economics Paper 2 long-question house style, as a fixed prompt block (k-0837, user
 * u-6oc4: "use the long-question house style from the wording skill in LQ drafting and Improve
 * wording"; u-8gcg: every long-question AI action).
 *
 * The measurement is the dse-econ-wording skill's (665 parts of 219 HKDSE Paper 2 questions,
 * English and 中文; `lqStyle.json`, copied by `scripts/sync-lq-style.mjs`); its SKILL.md
 * § "Long questions (Paper 2)" states the same rules for teachers' AIs. The prose here follows
 * that section; every count, the command table, the never-used words and the templates are
 * built from the data, so the block cannot drift from it (`lqProfile.test.ts`).
 *
 * The long-question counterpart of `DSE_STYLE_PROFILE` (MC): put `LQ_STYLE_PROFILE` first,
 * unchanged, in the system prompt of every AI call that writes or improves a long question. It
 * is built once at load from fixed data, so every call sends the same bytes (a provider's prompt
 * cache can reuse it). Change it only on purpose and bump `LQ_STYLE_PROFILE_VERSION`; new data
 * from the skill needs a new version too (the sync script refuses otherwise).
 *
 * The deterministic half of the same rules is `check.ts:checkLqStyle`.
 */
export const LQ_STYLE_PROFILE_VERSION = 1;

/** Opens the block: a marker tests and a mock server can find. */
export const LQ_STYLE_MARKER = 'HKDSE ECONOMICS PAPER 2 LONG QUESTION HOUSE STYLE';

const usual = (c: LqCommand): string => {
  const median = String(c.median);
  return c.range[0] === c.range[1] ? `${median}` : `${median} (${c.range[0]}-${c.range[1]})`;
};

/** One command as a line: the papers' forms (older or rarer after "/"), how often, and its marks. */
function commandLine(c: LqCommand): string {
  const zh = c.n[1] > 0 ? c.zh : 'not measured: no 中文 part used it';
  return `- ${c.en} | 中文 ${zh} | ${c.n[0]} parts | marks usually ${usual(c)}`;
}

/**
 * The templates the block lists: those the papers used at least `LQ_BAND_MIN_PARTS` times (the same bar
 * as the marks bands), so the rare shapes and the data-based essay (a shape of its own, not drafted
 * here) stay out and the block stays near the MC block's size.
 */
export const lqTemplates = (d: LqStyleData = LQ_STYLE) => d.templates.filter((t) => t.basisCount >= LQ_BAND_MIN_PARTS);

export function buildLqStyleProfile(d: LqStyleData = LQ_STYLE, version = LQ_STYLE_PROFILE_VERSION): string {
  const cov = d.coverage;
  const pm = d.partMarks.all;
  const commands = Object.values(d.commands);
  const common = commands.filter((c) => c.n[0] >= LQ_BAND_MIN_PARTS);
  const rare = commands.filter((c) => c.n[0] < LQ_BAND_MIN_PARTS);
  return [
    `${LQ_STYLE_MARKER} (v${version}). Measured on ${cov.leafParts} parts of ${cov.questions} HKDSE Paper 2 questions (${cov.nPapers} papers: the Sample and Practice Papers, 2012-2025), English and 中文. Write every long (structured) question in this style, in each language asked for. It is a style guide only: take no wording, scenario or numbers from past papers. Where the papers changed, follow the recent ones.`,
    '',
    'A. THE QUESTION AND ITS MARKS',
    '- Section A: short questions of 3-12 marks (mostly 4-6), 1-4 parts (two is the most common; a third have one part). Section B: longer questions of 9-22 marks (mostly 13-17), 3-5 parts, with (i), (ii) under a part in about half. (The data-based question and the electives are separate shapes.)',
    '- The paper prints each part\'s marks after it ("(3 marks)", "(1 mark)"; 中文 「(3分)」). A part that only leads into (i), (ii) has no marks of its own.',
    `- Parts are short: 2 marks is the most common (${pm['2'] ?? 0} parts), then 3 (${pm['3'] ?? 0}) and 4 (${pm['4'] ?? 0}); ${d.partMarks.le4Pct}% carry 4 marks or fewer. About 2 marks for each point asked: "ONE ..." 2 marks, "TWO ..." 4 marks. A calculation 1-4, "Indicate ... in Figure N" 1-2, a diagram with an explanation 4-8.`,
    '- Lighter parts first; the last part carries the most marks in 60% of questions. A question opens with a question, a calculation or a question plus "Explain your answer."; it ends with a question plus "Explain your answer.", a calculation, "Suggest ..." or "Explain how ...".',
    '',
    'B. THE STEM',
    '- Section A: 41% have no stem (the parts carry everything); otherwise a short text, a table or a figure: median 34 words, 90% at most 53 (中文 40 / 79 characters), one sentence (at most three). Section B: median 37 words.',
    '- Present tense. "Suppose ..." / 「假設……」 for a change. Generic names (Country A, Firm X, Mr Chan; 甲國、X 公司、陳先生) or a Hong Kong setting (47% of Section B stems). A table or figure has a lead-in: "The table below shows ..." / 「下表顯示……」.',
    '',
    'C. COMMAND WORDS AND THEIR MARKS',
    'Each part has one instruction, at its start (after a lead-in such as "With the aid of a diagram," or "In terms of efficiency,"). Usual marks are the median, the range in brackets is what the papers gave. Where a form lists others after "/", the first is the recent one: write it.',
    ...common.map(commandLine),
    `- Rare (under ${LQ_BAND_MIN_PARTS} parts): ${rare.map((c) => `${c.en.replace(/\s*\(.*?\)\s*/g, ' ').trim()} ${c.n[0]}`).join(', ')}.`,
    `- Never used (0 of ${cov.leafParts}): ${d.neverEn.join(', ')}; 中文 ${d.neverZh.join('、')}. "Analyse" / 「分析」 only twice.`,
    '',
    'D. SET PHRASINGS',
    '- "Explain your answer." / 「解釋你的答案。」 after a question: the form of recent papers (no bare "? Explain." in 2023 and 2025; older papers wrote "? Explain." / 「試加解釋。」). "Briefly explain your answer." / 「簡單解釋你的答案。」 after "Suggest ...".',
    '- "With the aid of a diagram," / 「以一幅供需圖輔助，」; "With the aid of Figure 2," / 「以圖 2 輔助，」; "WITHOUT using a diagram" / 「毋須運用圖表」 when none is wanted.',
    '- "Show your workings." / 「列示你的計算。」 after "Calculate ...".',
    '- "Refer to Source B." / 「參考資料 B。」 and "Based on the above information," / 「根據以上資料，」, more often since 2019.',
    '- A quoted claim in single quotes ‘...’ (中文 「...」), then "Do you agree? Explain your answer." / 「你同意嗎？解釋你的答案。」 or "Justify this statement." / 「論證以上陳述。」. Never double quotes.',
    '- Lead-ins: "In terms of [concept], ..." / 「以[概念]為依據，……」; "From the viewpoint of [stakeholder], ..." / 「從[持份者]的角度，……」; "Apart from [factor], ..." / 「除了[因素]外，……」; "With reference to your answer in (a), ..." / 「參考題 (a) 的答案，……」; "(Hint: ...)" / 「（提示：……）」.',
    '- The number of points asked in capitals: ONE, TWO, THREE (bold in some years only); "ONE argument FOR and ONE argument AGAINST" / 「正反論點各一」; "ONE advantage and ONE disadvantage" / 「優點和缺點各一」; "EACH"; NOT.',
    '- Modality: "would" (105 parts), "may" (72), "will" (69), "possible" (31); "should" and "could" are rare.',
    '',
    'E. 中文 AND NUMBERS',
    '- Hong Kong Traditional Chinese with the EDB terms; full-width punctuation ，。？：；、「」（）.',
    '- "$" before the number ($120); thousands separated by a space (10 000), never a comma; 中文 1 500 百萬元、30 億元 with no "$" before 百萬元 or 億元.',
    '',
    'F. TEMPLATES: generic shapes the papers use. Placeholders in [brackets]; write your own scene and economics, and never use a template\'s words as a whole question.',
    ...lqTemplates(d).map((t) => `- ${t.en} | ${t.zh} | ${t.marks} marks`),
  ].join('\n');
}

export const LQ_STYLE_PROFILE = buildLqStyleProfile();
