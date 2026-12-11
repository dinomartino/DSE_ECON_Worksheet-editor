'use client';

import {
  useCallback,
  useEffect,
  useState,
  type ComponentType,
} from 'react';
import { Button } from '@/components/ui';
import { Dialog, DialogTabs } from '@/components/ui/Dialog';
import { localize, resolveMessages } from '@/i18n/catalogue';
import { uiLanguage, useMessages, useUiLanguage } from '@/i18n/language';
import {
  ownPaneAvailable,
  settingsParts,
  settingsTarget,
  type CloseGuard,
  type SettingsPartSlot,
  type SettingsSectionDef,
  type SettingsSectionProps,
} from '@/settings/sections';
import { appSettings } from '@/settings/store';
import type { SettingsEnv } from '@/settings/types';
import type { SettingsRequest } from '@/store/appDialogs';
import { SETTINGS_MESSAGES } from './messages';
import { partAnchor, scrollToGroup, SettingsGroup } from './SettingsGroup';

/**
 * App Settings: this browser or computer, every worksheet — never the document (that is
 * Setup). Built like `DocumentSettings`: a fixed-height tabbed dialog whose panes scroll
 * on their own. Each pane loads only when shown.
 */

export const settingsDescription = (env: SettingsEnv, lang = uiLanguage()): string =>
  resolveMessages(SETTINGS_MESSAGES, lang).description(env.desktop);

/** A deep link to an unknown or unavailable section opens the first one; a part's id opens its tab. */
export function initialSection(
  sections: readonly SettingsSectionDef[],
  requested?: string,
): string {
  const { tab } = settingsTarget(requested);
  return sections.find((s) => s.id === tab)?.id ?? sections[0]?.id ?? '';
}

export type CloseInput = 'done' | 'dismiss' | { answered: boolean };
export type CloseStep = { close: true } | { close: false; asking: boolean };

/**
 * Every route out of the dialog. Done and 'dismiss' (Escape, ✕, the scrim) ask first over
 * an unsaved key; a second dismiss drops the question; an answer closes only when Discard
 * or the save succeeded. Nothing moves while a save runs.
 */
export function closeStep(at: { asking: boolean; saving: boolean; guarded: boolean }, input: CloseInput): CloseStep {
  const stay = (asking: boolean): CloseStep => ({ close: false, asking });
  if (at.saving) return stay(at.asking);
  if (typeof input === 'object') {
    if (!at.asking) return stay(false);
    return input.answered ? { close: true } : stay(false);
  }
  if (input === 'dismiss' && at.asking) return stay(false);
  if (at.guarded) return stay(true);
  return { close: true };
}

/** Runs the guard's answer: Discard proceeds; Save proceeds only when the save succeeded. */
export async function answerGuard(
  guard: CloseGuard,
  answer: 'discard' | 'save',
): Promise<boolean> {
  if (answer === 'discard') return true;
  try {
    return await guard.save.run();
  } catch {
    return false;
  }
}

/** Loads the shown section's pane (only that one) and renders it. */
function SectionPane({
  def,
  onLoaded,
  ...props
}: { def: SettingsSectionDef; onLoaded?: () => void } & SettingsSectionProps) {
  const m = useMessages(SETTINGS_MESSAGES);
  const [loaded, setLoaded] = useState<{
    def: SettingsSectionDef;
    Pane: ComponentType<SettingsSectionProps> | null;
  }>();
  useEffect(() => {
    let live = true;
    def.load().then(
      (m) => live && setLoaded({ def, Pane: m.default }),
      () => live && setLoaded({ def, Pane: null }),
    );
    return () => {
      live = false;
    };
  }, [def]);
  const ready = loaded?.def === def;
  useEffect(() => {
    if (ready) onLoaded?.();
  }, [ready, onLoaded]);
  if (!loaded || loaded.def !== def)
    return <p className="text-xs text-ink-subtle">{m.loading}</p>;
  if (!loaded.Pane)
    return (
      <p className="text-xs text-danger-ink">{m.loadFailed}</p>
    );
  const Pane = loaded.Pane;
  return <Pane {...props} />;
}

/**
 * A part shown inside a tab (Your AI app in AI, the term list in Language & terms): its
 * sub-heading and line, then its own lazily loaded pane. A deep link to the part scrolls
 * here once the pane is in.
 */
function PartBlock({
  def,
  focused,
  first,
  ...props
}: { def: SettingsSectionDef; focused: boolean; first: boolean } & SettingsSectionProps) {
  const lang = useUiLanguage();
  const anchor = partAnchor(def.id);
  const onLoaded = useCallback(() => {
    if (focused) scrollToGroup(anchor);
  }, [focused, anchor]);
  return (
    <SettingsGroup id={anchor} first={first} title={localize(def.label, lang)} description={localize(def.description, lang)}>
      <div className={def.wide ? undefined : 'max-w-[720px]'}>
        <SectionPane def={def} onLoaded={onLoaded} {...props} />
      </div>
    </SettingsGroup>
  );
}

export function AppSettingsDialog({
  sections,
  env,
  request,
  onClose,
}: {
  /** Registered and available; never empty (the host renders nothing otherwise). */
  sections: readonly SettingsSectionDef[];
  env: SettingsEnv;
  request: SettingsRequest;
  onClose: () => void;
}) {
  const [active, setActive] = useState(() =>
    initialSection(sections, request.section),
  );
  const [guard, setGuard] = useState<CloseGuard | null>(null);
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const lang = useUiLanguage();
  const m = resolveMessages(SETTINGS_MESSAGES, lang);
  // Read each render: a write refused while the dialog is open shows the line on the next.
  const persistent = appSettings.persistent();

  const def = sections.find((s) => s.id === active) ?? sections[0];
  const target = settingsTarget(request.section);
  const deepLinked = def !== undefined && def.id === target.tab;

  const setCloseGuard = useCallback((next: CloseGuard | null) => {
    setGuard(next);
    if (!next) setAsking(false);
  }, []);

  const step = (input: CloseInput, at = { asking, saving, guarded: guard !== null }) => {
    const next = closeStep(at, input);
    if (next.close) onClose();
    else setAsking(next.asking);
  };

  const answer = async (choice: 'discard' | 'save') => {
    if (!guard || !asking || saving) return;
    setSaving(true);
    const proceed = await answerGuard(guard, choice);
    setSaving(false);
    step({ answered: proceed }, { asking, saving: false, guarded: true });
  };

  return (
    <Dialog
      title={m.title}
      description={settingsDescription(env, lang)}
      onClose={() => step('dismiss')}
      size="large"
      scrollBody={false}
      footer={
        <AppSettingsFooter
          asking={asking}
          guard={guard}
          saving={saving}
          onClose={step}
          onAnswer={(choice) => void answer(choice)}
        />
      }
    >
      <DialogTabs<string>
        value={def?.id ?? ''}
        onChange={(id) => {
          if (id === active || guard) return;
          setActive(id);
        }}
        tabs={sections.map((s) => ({
          id: s.id,
          label: localize(s.label, lang),
          hint: s.hint === undefined ? undefined : localize(s.hint, lang),
        }))}
      >
        {!persistent && (
          <p className="mb-4 max-w-[720px] rounded-lg bg-warn-soft px-3 py-2 text-xs text-warn-ink">
            {m.storageBlocked}
          </p>
        )}
        {def && (
          <SectionBody
            def={def}
            env={env}
            lang={lang}
            request={request}
            deepLinked={deepLinked}
            focusPart={deepLinked ? target.part : undefined}
            setCloseGuard={setCloseGuard}
          />
        )}
      </DialogTabs>
    </Dialog>
  );
}

/** The shown tab: its heading and line, its own pane (when available here), and its parts. */
function SectionBody({
  def,
  env,
  lang,
  request,
  deepLinked,
  focusPart,
  setCloseGuard,
}: {
  def: SettingsSectionDef;
  env: SettingsEnv;
  lang: ReturnType<typeof useUiLanguage>;
  request: SettingsRequest;
  deepLinked: boolean;
  focusPart?: string;
  setCloseGuard: (guard: CloseGuard | null) => void;
}) {
  const own = ownPaneAvailable(def, env);
  const parts = settingsParts(def.id, env);
  const slots: SettingsPartSlot[] = parts.map((part, index) => {
    const linked = part.id === focusPart;
    return {
      id: part.id,
      label: localize(part.label, lang),
      node: (
        <PartBlock
          key={part.id}
          def={part}
          focused={linked}
          first={!own && index === 0}
          env={env}
          focus={linked ? request.focus : undefined}
          params={linked ? request.params : undefined}
          setCloseGuard={setCloseGuard}
        />
      ),
    };
  });
  const wide = def.wide || parts.some((part) => part.wide);
  const placed = own && def.placesParts;
  return (
          // The large dialog is for long lists: a form pane keeps a form's width, so its
          // fields and option cards do not stretch across the panel.
          <section
            aria-labelledby={`settings-${def.id}`}
            className={wide ? undefined : 'max-w-[720px]'}
          >
            <h3
              id={`settings-${def.id}`}
              className="text-[15px] font-semibold text-ink"
            >
              {localize(def.label, lang)}
            </h3>
            <p className="mb-4 mt-0.5 max-w-[640px] text-xs text-ink-muted">
              {localize(def.description, lang)}
            </p>
            {own && (
              <div className={def.wide || !wide ? undefined : 'max-w-[720px]'}>
                <SectionPane
                  def={def}
                  env={env}
                  focus={deepLinked && !focusPart ? request.focus : undefined}
                  params={deepLinked && !focusPart ? request.params : undefined}
                  setCloseGuard={setCloseGuard}
                  parts={placed ? slots : undefined}
                />
              </div>
            )}
            {!placed && slots.length > 0 && (
              <div className={own ? 'mt-6 space-y-6' : 'space-y-6'}>
                {slots.map((slot) => slot.node)}
              </div>
            )}
          </section>
  );
}

export function AppSettingsFooter({
  asking,
  guard,
  saving,
  onClose,
  onAnswer,
}: {
  /** Set while the close guard's question replaces the buttons. */
  asking: boolean;
  guard: CloseGuard | null;
  saving: boolean;
  onClose: (intent: 'done') => void;
  onAnswer: (answer: 'discard' | 'save') => void;
}) {
  const m = useMessages(SETTINGS_MESSAGES);
  if (asking && guard) {
    return (
      <>
        <span role="status" className="mr-auto text-[13px] text-ink">
          {guard.message}
        </span>
        <Button disabled={saving} onClick={() => onAnswer('discard')}>
          {m.discard}
        </Button>
        <Button
          variant="primary"
          disabled={saving}
          onClick={() => onAnswer('save')}
        >
          {saving ? m.testing : guard.save.label}
        </Button>
      </>
    );
  }
  return (
    <Button variant="primary" onClick={() => onClose('done')}>
      {m.done}
    </Button>
  );
}
