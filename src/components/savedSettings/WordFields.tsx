'use client';

import { useMessages } from '@/i18n/language';
import { plain } from '@/model/text';
import type { LanguageMode } from '@/model/types';
import type { SettingWord, WordEdits } from '@/model/worksheetSettings';
import { SAVED_SETTINGS_MESSAGES } from './messages';

type Side = 'en' | 'zh';

/** The sides to type: those the paper shows, and any that already says something (else its old topic would stay unseen). */
function sidesOf(word: SettingWord, language: LanguageMode): Side[] {
  return (['en', 'zh'] as const).filter(
    (side) => language === 'bilingual' || language === side || plain(word.text[side]).trim() !== '',
  );
}

/**
 * The words of a saved set, ready to retype: each with where it prints, holding what it said
 * last time. A click selects the whole of it, so the new topic is typed straight over.
 */
export function WordFields({
  words,
  edits,
  onChange,
  language,
}: {
  words: readonly SettingWord[];
  edits: WordEdits;
  onChange: (next: WordEdits) => void;
  language: LanguageMode;
}) {
  const m = useMessages(SAVED_SETTINGS_MESSAGES);
  return (
    <div className="space-y-2">
      {words.map((word) => {
        const place = m[`place_${word.place}`];
        const sides = sidesOf(word, language);
        return (
          <div key={word.path} className="flex items-start gap-3" data-setting-word={word.path}>
            <span className="w-24 shrink-0 pt-2 text-[12px] text-ink-muted">{place}</span>
            <div className={`grid min-w-0 flex-1 gap-2 ${sides.length > 1 ? 'grid-cols-2' : ''}`}>
              {sides.map((side) => {
                const was = plain(word.text[side]);
                const shared = {
                  value: edits[word.path]?.[side] ?? was,
                  'aria-label': sides.length > 1 ? `${place} (${side === 'en' ? m.sideEn : m.sideZh})` : place,
                  lang: side === 'zh' ? 'zh-HK' : 'en',
                  onFocus: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => event.target.select(),
                  onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                    onChange({ ...edits, [word.path]: { ...edits[word.path], [side]: event.target.value } }),
                  className:
                    'w-full min-w-0 rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors duration-150 ease-out-soft focus:border-accent focus:ring-2 focus:ring-accent/25',
                };
                // A one-line box would flatten a text the teacher broke over two lines.
                return was.includes('\n') ? (
                  <textarea key={side} rows={2} {...shared} className={`${shared.className} py-1.5`} />
                ) : (
                  <input key={side} type="text" {...shared} className={`${shared.className} h-9`} />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
