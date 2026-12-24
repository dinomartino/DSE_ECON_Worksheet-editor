import type { BiDraft, DrqSourceKind } from './types';

/**
 * What a Source's credit may say (k-1038, from the first live news DRQs). The people in a views
 * Source are the model's, whatever report the DRQ came from, so it says so and names no outlet. A
 * credit is a name and a date: the data notes a model hangs on it go, and a date reads as printed.
 */
export const VIEWS_CREDIT: BiDraft = { en: 'Views written for this exercise', zh: '意見為本練習而擬寫' };

export const isViews = (kind: DrqSourceKind): boolean => kind === 'views' || kind === 'forum' || kind === 'stakeholders';

export const saysWritten = (credit: BiDraft): boolean => (['en', 'zh'] as const).every((side) => !credit[side].trim() || credit[side].startsWith(VIEWS_CREDIT[side]));

/** Names the teacher's notes, which Mentor may send with a request (k-1077): never where a Source comes from. */
const NOTES_NAMED = /\b(?:reference|teaching|teacher['’]s) notes\b|DSEcon Mentor|教學筆記|參考筆記|老師(?:的)?筆記/i;
export const namesNotes = (...texts: string[]): boolean => texts.some((t) => NOTES_NAMED.test(t));

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function plainDates(text: string, side: keyof BiDraft): string {
  return text.replace(/(?<![\d-])(\d{4})-(\d{2})-(\d{2})(?![\d-])/g, (whole, year: string, month: string, day: string) => {
    const [m, d] = [Number(month), Number(day)];
    if (m < 1 || m > 12 || d < 1 || d > 31) return whole;
    return side === 'en' ? `${d} ${MONTHS[m - 1]} ${year}` : `${year}年${m}月${d}日`;
  });
}

const NOTE = String.raw`(?:Notes?|N\.B\.|註|注|備註|附註)\s*[:：]`;
const NOTE_AT = new RegExp(String.raw`^\s*${NOTE}`, 'i');
const NOTE_TO_END = new RegExp(String.raw`[\s;；,，.。(（]*(?<![A-Za-z])${NOTE}.*$`, 'is');
/** A percentage is data. Other numbers may be a date or a table's number, which belong in a credit. */
const DATA = /\d\s*(?:%|％|per ?cent|percentage point|個?百分點)|百分之/i;

/** A credit without the notes and figures hung on it. */
function withoutNotes(text: string): string {
  const [first, ...rest] = text
    .replace(/\s*(?:\(([^()]*)\)|（([^（）]*)）)/g, (whole, en?: string, zh?: string) => (NOTE_AT.test(en ?? zh ?? '') || DATA.test(en ?? zh ?? '') ? '' : whole))
    .replace(NOTE_TO_END, '')
    .split(/(?=[;；])|(?<=\.)(?=\s+[A-Z])|(?<=。)/);
  return [first, ...rest.filter((piece) => !DATA.test(piece))].join('').trim();
}

export const tidyCredit = (credit: BiDraft): BiDraft => ({ en: plainDates(withoutNotes(credit.en), 'en'), zh: plainDates(withoutNotes(credit.zh), 'zh') });
