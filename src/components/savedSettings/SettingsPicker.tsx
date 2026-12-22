'use client';

import { PaperSketch } from '@/components/start/PaperSketch';
import { Field } from '@/components/ui/Dialog';
import { useMessages } from '@/i18n/language';
import { SAVED_SETTINGS_MESSAGES } from './messages';
import { SettingsThumb } from './SettingsThumb';
import type { OpenedSettings } from './useSavedSettings';

/**
 * New worksheet → Start with: the standard form, or a saved set, each as a picture of its page
 * (the document type gallery's cards). Only drawn when there is a saved set to pick.
 */
export function SettingsPicker({
  sets,
  value,
  defaultId,
  onChange,
}: {
  sets: readonly OpenedSettings[];
  /** The picked set's id; '' = Standard. */
  value: string;
  defaultId: string;
  onChange: (id: string) => void;
}) {
  const m = useMessages(SAVED_SETTINGS_MESSAGES);
  const cards = [
    { id: '', name: m.standard, note: m.standardHint, picture: <PaperSketch type="classroom" /> },
    ...sets.map(({ entry, settings }) => ({
      id: entry.id,
      name: entry.name || m.untitled,
      note: entry.id === defaultId ? m.isDefault : '',
      picture: <SettingsThumb settings={settings} language={entry.language} width={78} />,
    })),
  ];
  return (
    <Field label={m.startFrom} hint={m.startFromHint}>
      <div role="radiogroup" aria-label={m.startFrom} className="grid max-h-[318px] grid-cols-4 gap-3 overflow-y-auto p-0.5">
        {cards.map((card) => {
          const selected = card.id === value;
          return (
            <button
              key={card.id || 'standard'}
              type="button"
              role="radio"
              aria-checked={selected}
              data-settings-choice={card.id || 'standard'}
              onClick={() => onChange(card.id)}
              className="group flex min-w-0 cursor-pointer flex-col text-left focus-visible:outline-none"
            >
              <span
                className={`flex justify-center rounded-lg border py-2.5 transition-colors duration-150 ease-out-soft group-focus-visible:ring-2 group-focus-visible:ring-accent ${
                  selected ? 'border-accent bg-accent/5 ring-1 ring-accent' : 'border-line bg-surface-sunken group-hover:bg-surface-hover'
                }`}
              >
                <span className="block w-[78px] transition-transform duration-[180ms] ease-out-soft group-active:scale-[0.985]">
                  {card.picture}
                </span>
              </span>
              <span
                title={card.name}
                className={`mt-1.5 line-clamp-2 break-words text-[12px] font-medium leading-snug transition-colors duration-150 ease-out-soft ${
                  selected ? 'text-accent-ink' : 'text-ink group-hover:text-accent-ink'
                }`}
              >
                {card.name}
              </span>
              {card.note && <span className="block text-[11px] leading-snug text-ink-muted">{card.note}</span>}
            </button>
          );
        })}
      </div>
    </Field>
  );
}
