import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { LanguageMode, Worksheet } from '@/model/types';
import { insertIntoOpenPaper } from '@/questionStudio/deliver';
import { DRQ_PARTS_MESSAGES } from '@/components/drq/parts.messages';
import { drqPartsOf, partKeysIn } from '@/model/drqParts';
import type { NewsBrief } from '@/news/brief';
import { emptyPaperFor } from '@/pastpapers/actions';
import type { WorksheetSummary } from '@/storage';
import { notify } from '@/store/notices';
import { useWorksheetStore } from '@/store/worksheetStore';
import type { DrqChatDraft } from '../chat/chatTypes';
import { DRQ_CHAT_MESSAGES } from '../chat/drq.messages';
import type { DrqStart } from '../chat/drqChat';
import { drqAsQuestion, drqForPaper } from '../drq/keepDrq';
import { startDrqPlan } from '../panel/drqStart';
import { buildOptions, usePaperChat } from '../panel/paperChat';
import type { TopicChatStore } from '../topics/topicChat';
import type { NewsPaper } from './NewsScreen';
import type { NewsState } from './newsStore';

interface OpenPaper {
  worksheet: (worksheet: Worksheet, language: LanguageMode) => void;
  document: (id: string, then: () => void) => void;
}

const words = () => resolveMessages(DRQ_CHAT_MESSAGES, uiLanguage());
const say = (body: string): void => void notify({ id: 'news-drq-not-started', tone: 'info', body });

/** What a DRQ from "What happened" is started with. */
function newsStart(brief: NewsBrief): DrqStart {
  const m = words();
  const outlets = [...new Set(brief.news.map((f) => f.outlet))].join(m.listSep);
  return { text: m.startNews(outlets), news: brief.news, articles: brief.articles, keyPoints: brief.keyPoints };
}

/** The name prints on the paper, so it follows the paper's language. */
export const newsPaperName = (language: LanguageMode): string => (language === 'zh' ? '資料回應題' : language === 'en' ? 'DRQ' : 'DRQ 資料回應題');

/** The papers a DRQ may go into, newest first: no bank, and no Paper 1. */
export const newsPapers = (summaries: readonly WorksheetSummary[]): NewsPaper[] =>
  [...summaries]
    .filter((s) => s.kind !== 'bank' && s.paper !== 'paper1')
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 12)
    .map((s) => ({ id: s.id, title: s.title }));

/**
 * "What happened" → the plan card (k-1038): the chosen paper opens (a new worksheet for ''), and
 * its ✦ Write chat plans the DRQ. A run already going is said before any paper is opened.
 */
export function planFromNews(
  brief: NewsBrief,
  language: LanguageMode,
  paper: string,
  open: OpenPaper,
): void {
  if (usePaperChat.getState().run) return say(words().startBusy);
  const start = () => {
    const result = startDrqPlan(newsStart(brief));
    if (!result.ok) say(result.words);
  };
  if (paper) return open.document(paper, start);
  open.worksheet(emptyPaperFor('classroom', newsPaperName(language), { lq: true }), language);
  start();
}

/**
 * The DRQ planned and written in the tab, with no paper (k-1078 step 4): from "What happened", or
 * from the teacher's own words. The topic keeps it. False when it did not start.
 */
export function planHere(from: NewsBrief | string, language: LanguageMode, news: Pick<NewsState, 'hasRoom' | 'setView'>, chat: TopicChatStore): boolean {
  const s = chat.getState();
  if (s.run) {
    say(words().startBusy);
    return false;
  }
  if (!news.hasRoom()) return false;
  s.setSettings({ language });
  void s.planDrq(typeof from === 'string' ? { text: from } : newsStart(from));
  news.setView('drq');
  return true;
}

/**
 * The version shown into a paper that opens for it ('' = a new worksheet), whole or only `parts`
 * (their keys, u-055m), less those the paper has. The draft stays in its topic.
 */
export function addDrqToPaper(d: DrqChatDraft, language: LanguageMode, paper: string, open: OpenPaper, parts?: readonly string[]): void {
  const put = () => {
    const here = partKeysIn(useWorksheetStore.getState().worksheet.questions);
    const fresh = parts?.filter((key) => !here.has(key));
    if (parts && fresh!.length < parts.length) {
      const asked = drqPartsOf(drqAsQuestion(d, buildOptions())!);
      const m = resolveMessages(DRQ_PARTS_MESSAGES, uiLanguage());
      say(m.already(asked.filter((part) => parts.includes(part.key) && here.has(part.key)).map((part) => `(${part.letter})`).join(m.listSep)));
      if (fresh!.length === 0) return;
    }
    const build = drqForPaper(d, buildOptions(), fresh);
    const result = build && insertIntoOpenPaper([build]);
    if (!result?.ok) say(result?.reason === 'readOnly' ? words().readOnly : words().notAdded);
  };
  if (paper) return open.document(paper, put);
  open.worksheet(emptyPaperFor('classroom', newsPaperName(language), { lq: true }), language);
  put();
}
