import { resolveMessages } from '@/i18n/catalogue';
import { uiLanguage } from '@/i18n/language';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { NewsBrief } from '@/news/brief';
import { emptyPaperFor } from '@/pastpapers/actions';
import type { WorksheetSummary } from '@/storage';
import { notify } from '@/store/notices';
import { DRQ_CHAT_MESSAGES } from '../chat/drq.messages';
import { startDrqPlan } from '../panel/drqStart';
import { usePaperChat } from '../panel/paperChat';
import type { NewsPaper } from './NewsScreen';

/** The name prints on the paper, so it follows the paper's language. */
export const newsPaperName = (language: LanguageMode): string => (language === 'zh' ? '時事資料回應題' : language === 'en' ? 'DRQ from news' : 'DRQ from news 時事資料回應題');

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
  open: { worksheet: (worksheet: Worksheet, language: LanguageMode) => void; document: (id: string, then: () => void) => void },
): void {
  const m = resolveMessages(DRQ_CHAT_MESSAGES, uiLanguage());
  const say = (body: string): void => void notify({ id: 'news-drq-not-started', tone: 'info', body });
  if (usePaperChat.getState().run) return say(m.startBusy);
  const outlets = [...new Set(brief.news.map((f) => f.outlet))].join(m.listSep);
  const start = () => {
    const result = startDrqPlan({ text: m.startNews(outlets), news: brief.news, articles: brief.articles, keyPoints: brief.keyPoints });
    if (!result.ok) say(result.words);
  };
  if (paper) return open.document(paper, start);
  open.worksheet(emptyPaperFor('classroom', newsPaperName(language), { lq: true }), language);
  start();
}
