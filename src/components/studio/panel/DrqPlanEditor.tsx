'use client';

import { useState, type ReactNode } from 'react';
import { useMessages, useUiLanguage } from '@/i18n/language';
import { cssFontFamilies } from '@/model/fonts';
import type { LanguageMode, Worksheet } from '@/model/types';
import type { Side } from '@/model/textSlots';
import { checkPlan, type DrqPlan } from '@/drqDraft';
import { ESSAY_CRITERIA, FACT_ORIGINS } from '@/drqDraft/types';
import { keyPointName, PickMenu } from '../chat/PickLine';
import { DRQ_CHAT_MESSAGES } from '../chat/drq.messages';
import {
  addCriterion,
  addPart,
  addSource,
  MAX_PARTS,
  MAX_SOURCES,
  planRows,
  planTotal,
  removeCriterion,
  removePart,
  removeSource,
  setCriterion,
  setEssay,
  setPart,
  setSource,
  toggleSource,
  type PartRef,
} from '../drq/drqEdit';
import { DrqNotes, KIND_ORDER, kindWords, originWords, say, useReadingSide } from './drqParts';

const input =
  'min-h-8 w-full rounded-md border border-line bg-surface px-2 py-1 text-[12.5px] text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/25 disabled:opacity-60';
const link = 'cursor-pointer rounded text-[12px] text-accent-ink underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';
/** On the white sheet, which no theme changes: literal colours, as `PastPaperSheet`. */
const onPaper = 'cursor-pointer rounded font-sans text-[12px] text-[#6b665c] underline-offset-2 hover:text-[#111111] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50';

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-[11.5px] text-ink-muted">
      <span className="mb-0.5 block">{label}</span>
      {children}
    </label>
  );
}

/** A line of text kept when the teacher leaves it (or presses Enter), so the plan isn't saved letter by letter. */
function Line({ label, value, disabled, onSave, name, long }: { label: string; value: string; disabled: boolean; onSave: (value: string) => void; name: string; long?: boolean }) {
  const save = (next: string) => {
    if (next.trim() !== value) onSave(next.trim());
  };
  return (
    <Labelled label={label}>
      {long ? (
        <textarea key={value} rows={2} defaultValue={value} disabled={disabled} onBlur={(e) => save(e.currentTarget.value)} className={`${input} resize-y`} data-drq-field={name} />
      ) : (
        <input
          key={value}
          defaultValue={value}
          disabled={disabled}
          onBlur={(e) => save(e.currentTarget.value)}
          // Not while an input method is composing: its Enter picks a character.
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
          className={input}
          data-drq-field={name}
        />
      )}
    </Labelled>
  );
}

/**
 * A line of the plan set as it would print (k-1148): the Source's label and caption, or the part's
 * letter, what it asks and its marks at the right; under it, small, what does not print. The whole
 * line is the button that opens it.
 */
function Row({ open, onToggle, title, label, words, marks, note, name, children }: { open: boolean; onToggle: () => void; title: string; label?: string; words: ReactNode; marks?: ReactNode; note: ReactNode; name: string; children: ReactNode }) {
  return (
    <li data-drq-row={name}>
      <button type="button" aria-expanded={open} title={title} onClick={onToggle} className="flex w-full cursor-pointer items-baseline gap-2 rounded-sm px-3.5 py-1 text-left hover:bg-[#f6f4ef] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent">
        {label && <span className="w-6 shrink-0">{label}</span>}
        <span className="min-w-0 flex-1 break-words">
          {words}
          <span className="block font-sans text-[11.5px] leading-snug text-[#6b665c]">{note}</span>
        </span>
        {marks && <span className="shrink-0">{marks}</span>}
      </button>
      {open && <div className="my-1 flex flex-col gap-2 border-y border-line bg-surface px-3.5 py-2.5 font-sans">{children}</div>}
    </li>
  );
}

/**
 * A DRQ's plan, line by line, each opened to be changed (k-1029): its Sources (kind, caption,
 * where the figures come from) and its parts (marks, key point, the Sources each refers to, the
 * essay's aim and criteria). The total and the checks follow every edit, free, on this computer.
 * On white paper in the paper's own type, as the past-paper cards show a question (k-1148).
 */
export function DrqPlanEditor({ plan, fonts, sides, language, marks, news, disabled, onChange }: { plan: DrqPlan; fonts: Worksheet['fonts']; sides: readonly Side[]; language: LanguageMode; marks?: number; news: boolean; disabled: boolean; onChange: (plan: DrqPlan) => void }) {
  const m = useMessages(DRQ_CHAT_MESSAGES);
  const zh = useUiLanguage() !== 'en';
  const [open, setOpen] = useState<string>();
  const [picking, setPicking] = useState(false);
  const toggle = (name: string) => {
    setPicking(false);
    setOpen((was) => (was === name ? undefined : name));
  };
  const change = (next: DrqPlan) => {
    if (next !== plan) onChange(next);
  };
  const side = useReadingSide(sides);
  const checked = checkPlan(plan, { sides, ...(marks ? { marks } : {}), news });
  const rows = planRows(plan);
  const nameOf = (ref: PartRef) => (ref.at === 'essay' ? 'essay' : `${ref.at}:${ref.index}`);
  const footer = (onRemove: (() => void) | undefined) => (
    <div className="flex items-center gap-3">
      <button type="button" className={link} onClick={() => setOpen(undefined)} data-drq-row-done>
        {m.done}
      </button>
      {onRemove && (
        <button
          type="button"
          className={link}
          disabled={disabled}
          onClick={() => {
            setOpen(undefined);
            onRemove();
          }}
          data-drq-remove
        >
          {m.remove}
        </button>
      )}
    </div>
  );
  return (
    <div data-drq-plan-editor>
      <div
        className="py-2.5 text-[14px] leading-snug text-[#111111]"
        style={{ background: '#ffffff', boxShadow: '0 1px 4px rgba(40, 36, 30, 0.16), 0 0 0 1px rgba(40, 36, 30, 0.06)', fontFamily: `${cssFontFamilies(fonts)}, serif` }}
      >
        <ul aria-label={m.sources}>
          {plan.sources.map((s, i) => {
            const name = `source:${s.letter}`;
            return (
              <Row
                key={name}
                name={name}
                open={open === name}
                onToggle={() => toggle(name)}
                title={m.editRow(m.source(s.letter))}
                words={m.sourceLine(m.source(s.letter), say(s.caption, side) || m.noCaption)}
                note={`${kindWords(s.kind, m)} · ${originWords(s.origin, m)}`}
              >
                <div className="grid grid-cols-2 gap-2">
                  <Labelled label={m.fieldKind}>
                    <select value={s.kind} disabled={disabled} onChange={(e) => change(setSource(plan, i, { kind: KIND_ORDER.find((k) => k === e.target.value) ?? s.kind }))} className={input} data-drq-field="kind">
                      {KIND_ORDER.map((k) => (
                        <option key={k} value={k}>
                          {kindWords(k, m)}
                        </option>
                      ))}
                    </select>
                  </Labelled>
                  <Labelled label={m.fieldOrigin}>
                    <select value={s.origin} disabled={disabled} onChange={(e) => change(setSource(plan, i, { origin: FACT_ORIGINS.find((o) => o === e.target.value) ?? s.origin }))} className={input} data-drq-field="origin">
                      {FACT_ORIGINS.map((o) => (
                        <option key={o} value={o}>
                          {originWords(o, m)}
                        </option>
                      ))}
                    </select>
                  </Labelled>
                </div>
                {sides.map((x) => (
                  <Line key={x} name={`caption-${x}`} label={x === 'en' ? m.fieldCaptionEn : m.fieldCaptionZh} value={s.caption[x]} disabled={disabled} onSave={(v) => change(setSource(plan, i, { caption: { ...s.caption, [x]: v } }))} />
                ))}
                <Line long name="shows" label={m.fieldShows} value={s.shows} disabled={disabled} onSave={(v) => change(setSource(plan, i, { shows: v }))} />
                {footer(plan.sources.length > 1 ? () => change(removeSource(plan, i)) : undefined)}
              </Row>
            );
          })}
        </ul>
        {plan.sources.length < MAX_SOURCES && (
          <button type="button" className={`${onPaper} mx-3.5 my-1`} disabled={disabled} onClick={() => change(addSource(plan))} data-drq-add-source>
            ＋ {m.addSource}
          </button>
        )}
        <ul className="mt-2" aria-label={m.parts}>
          {rows.map(({ ref, label, part }) => {
            const name = nameOf(ref);
            const essay = ref.at === 'essay';
            const letters = part.sources.join(m.listSep);
            return (
              <Row
                key={name}
                name={name}
                open={open === name}
                onToggle={() => toggle(name)}
                title={m.editRow(label)}
                label={label}
                // An older plan may not say what a part asks: its key point stands in.
                words={part.asks || keyPointName(part.keyPoint, language)}
                marks={<span data-drq-row-marks={part.marks}>({m.marks(part.marks)})</span>}
                note={
                  <>
                    {[essay && m.essay, keyPointName(part.keyPoint, language), part.sources.length === 0 ? m.noSource : part.sources.length === 1 ? m.source(letters) : m.sourceMany(letters)].filter(Boolean).join(' · ')}
                    {essay && say(plan.essay.aim, side) && <span className="block">{m.aim(say(plan.essay.aim, side))}</span>}
                    {essay && plan.essay.criteria.length > 0 && <span className="block">{m.judgedBy(plan.essay.criteria.map((c) => say(c, side)).filter(Boolean).join(m.listSep))}</span>}
                  </>
                }
              >
                <div className="flex flex-wrap items-end gap-3">
                  <Labelled label={m.fieldMarks}>
                    <input
                      key={part.marks}
                      type="number"
                      min={1}
                      max={20}
                      step={1}
                      defaultValue={part.marks}
                      disabled={disabled}
                      onBlur={(e) => {
                        const n = Math.round(Number(e.currentTarget.value));
                        if (n >= 1 && n <= 20) change(setPart(plan, ref, { marks: n }));
                        else e.currentTarget.value = String(part.marks);
                      }}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      className={`${input} w-20 tabular-nums`}
                      data-drq-field="marks"
                    />
                  </Labelled>
                  <div role="group" aria-label={m.fieldSources} className="text-[11.5px] text-ink-muted">
                    <span className="mb-0.5 block">{m.fieldSources}</span>
                    <span className="flex flex-wrap gap-1">
                      {plan.sources.map((s) => {
                        const on = part.sources.includes(s.letter);
                        return (
                          <button
                            key={s.letter}
                            type="button"
                            aria-pressed={on}
                            aria-label={m.source(s.letter)}
                            disabled={disabled}
                            onClick={() => change(toggleSource(plan, ref, s.letter))}
                            className={`h-8 w-8 cursor-pointer rounded-md border text-[12.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${on ? 'border-accent bg-accent-soft font-semibold text-accent-ink' : 'border-line bg-surface text-ink-muted hover:border-line-strong'}`}
                            data-drq-letter={s.letter}
                          >
                            {s.letter}
                          </button>
                        );
                      })}
                    </span>
                  </div>
                </div>
                <div className="text-[12.5px]">
                  <span className="mb-0.5 block text-[11.5px] text-ink-muted">{m.fieldKeyPoint}</span>
                  <span className="text-ink">{keyPointName(part.keyPoint, language)}</span>{' '}
                  <button type="button" className={link} disabled={disabled} aria-expanded={picking} onClick={() => setPicking((v) => !v)} data-drq-key-point>
                    {m.change}
                  </button>
                  {picking && (
                    <PickMenu
                      current={part.keyPoint}
                      others={[]}
                      language={language}
                      onPick={(code) => {
                        setPicking(false);
                        change(setPart(plan, ref, { keyPoint: code }));
                      }}
                      onClose={() => setPicking(false)}
                    />
                  )}
                </div>
                <Line long name="asks" label={m.fieldAsks} value={part.asks} disabled={disabled} onSave={(v) => change(setPart(plan, ref, { asks: v }))} />
                <Line long name="needs" label={m.fieldNeeds} value={part.needs} disabled={disabled} onSave={(v) => change(setPart(plan, ref, { needs: v }))} />
                {essay && (
                  <>
                    {sides.map((x) => (
                      <Line key={x} name={`aim-${x}`} label={x === 'en' ? m.fieldAimEn : m.fieldAimZh} value={plan.essay.aim[x]} disabled={disabled} onSave={(v) => change(setEssay(plan, { aim: { ...plan.essay.aim, [x]: v } }))} />
                    ))}
                    {plan.essay.criteria.map((c, i) => (
                      <div key={i} className="flex items-end gap-2" data-drq-criterion={i}>
                        {sides.map((x) => (
                          <div key={x} className="min-w-0 flex-1">
                            <Line name={`criterion-${x}`} label={x === 'en' ? m.fieldCriterionEn(i + 1) : m.fieldCriterionZh(i + 1)} value={c[x]} disabled={disabled} onSave={(v) => change(setCriterion(plan, i, { ...c, [x]: v }))} />
                          </div>
                        ))}
                        {plan.essay.criteria.length > ESSAY_CRITERIA.min && (
                          <button type="button" className={`${link} pb-2`} disabled={disabled} onClick={() => change(removeCriterion(plan, i))}>
                            {m.remove}
                          </button>
                        )}
                      </div>
                    ))}
                    {plan.essay.criteria.length < ESSAY_CRITERIA.max && (
                      <button type="button" className={`${link} self-start`} disabled={disabled} onClick={() => change(addCriterion(plan))} data-drq-add-criterion>
                        ＋ {m.addCriterion}
                      </button>
                    )}
                  </>
                )}
                {footer(!essay && !(ref.at === 'parts' && plan.parts.length <= 1) ? () => change(removePart(plan, ref)) : undefined)}
              </Row>
            );
          })}
        </ul>
        <div className="flex items-baseline gap-3 px-3.5 pt-1">
          {plan.parts.length + plan.after.length < MAX_PARTS && (
            <button type="button" className={onPaper} disabled={disabled} onClick={() => change(addPart(plan))} data-drq-add-part>
              ＋ {m.addPart}
            </button>
          )}
          <span className="flex-1" />
          <span className={`${checked.notes.some((n) => n.code === 'total') ? 'text-[#b42318]' : ''}`} data-drq-total={planTotal(plan)}>
            {m.total(planTotal(plan))}
          </span>
        </div>
      </div>
      {checked.fails.length > 0 && (
        <p className="px-1 pt-2 text-[12px] leading-snug text-danger-ink" data-drq-fails>
          {m.cannotWrite} {zh ? checked.failsZh.join('；') : checked.fails.join('; ')}
        </p>
      )}
      <DrqNotes notes={checked.notes} head={m.planNotes} className="px-1 pt-2" />
    </div>
  );
}

/** Whether the writer can take this plan at all (a source and a part, whole marks). */
export const planWritable = (plan: DrqPlan, sides: readonly Side[], news: boolean): boolean => checkPlan(plan, { sides, news }).fails.length === 0;
