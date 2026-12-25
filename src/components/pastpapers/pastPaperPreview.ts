import { diagramImages } from '@/components/start/thumbnail';
import { questionClipboardHtml, worksheetClipboardHtml } from '@/export/clipboard';
import { cssFontFamilies } from '@/model/fonts';
import { contentWidth, pageSetupOf } from '@/model/page';
import { answerBlocksOf } from '@/model/answerBlocks';
import { anchorSchemeMismatch, isSchemeEmpty, type SchemeMismatch } from '@/model/markScheme';
import { plain } from '@/model/text';
import type { BiText, LanguageMode, OutputMode, QuestionPart, StructuredQuestion, Worksheet } from '@/model/types';
import type { PastPaperItem } from '@/pastpapers/pack';
import { requireQuestionType } from '@/registry';
import { withNotationInMarksColumn } from '@/pastpapers/schemeNotation';
import type { RenderNode } from '@/render/ir';

/**
 * One past-paper question as it prints, for the Past paper bank's cards (k-0443): through
 * the IR's clipboard reader, as the 題庫 preview (`bank/page/questionPreview.ts`), so the
 * card can never disagree with what a copy prints. The question keeps its number in the
 * paper it came from; a shared stimulus is drawn above it on its own, its range read as
 * "the questions below" (no numbers yet: a copy gets them from the paper it lands in).
 */

const PREVIEW_CSS =
  ':host{all:initial;display:block}' +
  // flow-root: a scheme's last line can be only a floated "max: 2", which would otherwise add
  // nothing to the height the card is given and hang over its bottom edge (k-1093).
  '.sheet{display:flow-root;box-sizing:border-box;background:#ffffff;color:#111111;color-scheme:light;text-align:left}' +
  '.sheet *{line-height:max(12pt,calc(12em / 11))}' +
  '.sheet p,.sheet h1,.sheet h2,.sheet h3,.sheet ul,.sheet ol,.sheet li{margin-block:0}' +
  '.sheet img{max-width:100%;height:auto}' +
  '.sheet .stimulus{padding-bottom:8px;margin-bottom:8px;border-bottom:1px dashed #c9c4ba}' +
  // A marks label floats right inside a hung paragraph and so inherits its negative
  // text-indent: the float came out narrower than its words, which then ran over the
  // question's line once a narrow card wrapped it (k-0784, seen at 390 and 820).
  '.sheet span[style^="float:right"]{text-indent:0}' +
  // The gap a question keeps above itself on a paper: nothing to read on a card.
  '.sheet>p:first-child,.sheet>.stimulus>p:first-child,.sheet>.stimulus+p{margin-top:0!important}';

const bodyOf = (html: string) => /<body style="[^"]*">([\s\S]*)<\/body>/.exec(html)?.[1] ?? '';

export interface PastPaperPreview {
  html: string;
  widthPx: number;
}

/** Blank lines the question carries above itself (its gap on a paper): nothing to read on a card. */
const withoutLeadingBlanks = (html: string) => html.replace(/^(?:\s*<p[^>]*>(?:&nbsp;|\s|<br\s*\/?>)*<\/p>)+/, '');

/**
 * The Student version: the card's own chip says the answer, so the paper never repeats it.
 * With `scheme` (a long question's Marking scheme button, design § 3.2 item 2), the Teacher
 * version: each part's answer and official marking scheme under it, by the same renderer as
 * the teacher's paper (`render/markScheme.ts`), so the card shows what a copy will print.
 */
export function pastPaperPreviewHtml(
  item: PastPaperItem,
  doc: Worksheet,
  language: LanguageMode,
  { scheme = false }: { scheme?: boolean } = {},
): PastPaperPreview | undefined {
  const base: Worksheet = { ...doc, bands: undefined, versions: undefined, layout: [], questions: [], flow: [] };
  const single: Worksheet = { ...base, questions: [item.question], flow: [{ type: 'question', id: item.question.id }] };
  const mode: OutputMode = { language, version: scheme ? 'teacher' : 'student', omitAnswerSpace: true };
  // The Teacher view shows a plain-text answer's "@2; max: 4" as a scheme does, in the marks column.
  const notation = scheme ? (nodes: RenderNode[]) => withNotationInMarksColumn(nodes, language) : undefined;
  let body = withoutLeadingBlanks(
    bodyOf(questionClipboardHtml(single, item.question.id, mode, diagramImages(single, mode), item.source.number, notation)),
  );
  if (!body) return undefined;
  if (item.stimulus) {
    const lead: Worksheet = {
      ...base,
      title: { en: [], zh: [] },
      instructions: { en: [], zh: [] },
      layout: [item.stimulus],
      flow: [{ type: 'layout', id: item.stimulus.id }],
    };
    const stimulus = withoutLeadingBlanks(bodyOf(worksheetClipboardHtml(lead, mode, diagramImages(lead, mode))));
    if (stimulus) body = `<div class="stimulus">${stimulus}</div>${body}`;
  }
  const printed = `font-family:${cssFontFamilies(doc.fonts, "'", ',')},serif;font-size:${doc.baseFontSize ?? 11}pt;`;
  const widthPx = contentWidth(pageSetupOf(single)) / 15;
  return {
    widthPx,
    html:
      `<style>${PREVIEW_CSS}</style>` +
      `<div class="sheet" lang="${language === 'zh' ? 'zh-HK' : 'en'}" style="width:${widthPx}px;${printed}">${body}</div>`,
  };
}

/** The answer's letter (A, B…), for the card's chip; undefined when the question names none. */
export function answerLetter(item: PastPaperItem): string | undefined {
  const index = (item.question as { answerIndex?: unknown }).answerIndex;
  return typeof index === 'number' && index >= 0 && index < 26 ? String.fromCharCode(65 + index) : undefined;
}

/** What a long question's card says about its marking scheme (design § 3.2 item 2). */
export interface SchemeFacts {
  /** Anything the Teacher version adds: an answer or a marking scheme on some leaf. */
  teacher: boolean;
  /**
   * Leaves whose scheme totals other than the marks printed for them ("(b)": 7 against 6); a part
   * for a mark its sub-parts share. Labels are the card's: an excerpt of Q13(b) prints as (a).
   */
  mismatches: (SchemeMismatch & { label: string })[];
}

const hasWords = (text: BiText | undefined) => !!text && (plain(text.en).trim() !== '' || plain(text.zh).trim() !== '');
type AnswerOwner = Pick<QuestionPart, 'answer' | 'answerBlocks' | 'answerDiagram'>;
const answered = (owner: AnswerOwner) => hasWords(owner.answer) || answerBlocksOf(owner).length > 0;

/** A long question's scheme facts; undefined for MC. HKEAA's numbers are shown as they are, never corrected (D3). */
export function schemeFacts(item: PastPaperItem): SchemeFacts | undefined {
  const question = item.question;
  if (question.type !== 'structured') return undefined;
  const structured = question as StructuredQuestion;
  const anchors = requireQuestionType(question).qualityView?.(question).anchors ?? [];
  const owners: AnswerOwner[] = [structured, ...(structured.parts ?? []).flatMap((part) => [part, ...(part.subParts ?? [])])];
  const schemed = anchors.some((anchor) => anchor.scheme !== undefined && !isSchemeEmpty(anchor.scheme));
  const mismatches = anchors.flatMap((anchor) => {
    const off = anchorSchemeMismatch(anchor);
    // A run of sub-parts sharing a mark is named whole, "(a)(i)–(ii)", not by the one printing it.
    const run = anchor.sharedMark && anchor.sharedMark !== 'onPart' ? anchor.sharedMark.label : undefined;
    return off ? [{ label: run ?? anchor.label, ...off }] : [];
  });
  return { teacher: schemed || owners.some(answered), mismatches };
}
