'use client';

import { SpentLine } from '@/components/ai/SpentLine';
import { errorActions, runErrorAction } from '@/components/ai/errorActions';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { Button } from '@/components/ui';
import { SparkleIcon } from '@/components/ui/icons';
import { sideOf, type Messages } from '@/i18n/catalogue';
import { useUiLanguage } from '@/i18n/language';
import type { BiDraft, ItemDraft } from '@/generate/types';
import { groupPoints, isSchemeEmpty, routeGroups, schemeMax, schemeRoutes } from '@/model/markScheme';
import type { MarkScheme } from '@/model/markSchemeTypes';
import { plain } from '@/model/text';
import { MARK_SCHEME_WORDING } from '@/render/markScheme';
import type { Side } from '@/model/textSlots';
import { diffText } from '@/polish/diff';
import type { ProposedAnswer } from '@/answers/propose';
import type { BiText } from '@/model/types';
import type { AnswerProposal, ChatProposal, ModifyProposal } from '@/questionChat';
import { LayoutLines } from '@/components/studio/chat/LayoutLines';
import type { MarkChange } from '@/rewrite/marks';
import type { RewriteChange, RewriteField, RewriteWarning } from '@/rewrite/types';
import { useWorksheetStore } from '@/store/worksheetStore';
import { QUESTION_CHAT_MESSAGES } from './messages';
import { proposalFits, useQuestionChat, type AiTurn, type ChatTurn } from './chatStore';

export type M = Messages<typeof QUESTION_CHAT_MESSAGES>;

/**
 * The question chat's turns (u-x2xl), shown in the ✦ Write chat's one timeline (k-0827 step 3:
 * Draft u-cq0j and Modify k-0808 folded into the paper's chat, `studio/panel/QuestionThread.tsx`):
 * the teacher's messages and the AI's replies, each reply a card showing what would change in
 * the question (Draft: the whole question it would write; Modify: each changed text with the
 * words taken out struck and the words put in marked, a quick action's as Before / After, a moved
 * MC key, changed marks, and what to check before accepting), and Discard / Accept. Accept is one
 * commit with Undo. A closed chat's turns (`past`) are shown without any of their buttons. Screen only.
 */

/** One turn of the chat: the teacher's message, or the AI's reply with its proposal card. */
export function Turn({ turn, m, past = false }: { turn: ChatTurn; m: M; past?: boolean }) {
  if (turn.who === 'teacher') {
    return (
      <div className="flex justify-end" data-turn="teacher">
        {/* The paper chat's own request bubble (k-0827): one look for every turn in the timeline.
            `relative` holds its `sr-only` label: with no positioned box nearer than the app shell,
            the label sat at its unscrolled place below the window in a long chat (u-jngs, k-0930). */}
        <p className="relative max-w-[88%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md border border-line bg-surface-sunken px-3 py-2 text-[13px] leading-relaxed text-ink">
          <span className="sr-only">{m.you}: </span>
          {turn.quick ? (
            <span data-quick={turn.quick}>
              <span className="font-semibold">{turn.quick === 'focus' ? m.quickFocus : m.quickReword}</span>
              {turn.quick === 'focus' ? `: ${turn.text}` : <span className="block text-[12.5px] text-ink-muted">{m.quickRewordHelp}</span>}
            </span>
          ) : (
            turn.text || <span className="text-ink-muted">{m.fromSettings}</span>
          )}
        </p>
      </div>
    );
  }
  return <AiReply turn={turn} m={m} past={past} />;
}

function AiReply({ turn, m, past }: { turn: AiTurn; m: M; past: boolean }) {
  const side = sideOf(useUiLanguage());
  const store = useQuestionChat.getState();
  const pick = (t: { en: string; zh: string }) => (side === 'zh' ? t.zh || t.en : t.en || t.zh);
  let body: React.ReactNode;
  if (turn.status === 'working') {
    body = (
      <p className="flex items-center gap-2 text-[13px] text-ink-muted" role="status">
        <span aria-hidden className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
        {m.working}
      </p>
    );
  } else if (turn.status === 'stopped') {
    body = <Line text={m.stopped} retry={past ? undefined : () => store.retry(turn.id)} m={m} />;
  } else if (turn.status === 'error') {
    if (turn.gone || !turn.error) body = <p className="text-[13px] text-danger-ink">{m.gone}</p>;
    else {
      const error = turn.error;
      const control = { retry: () => store.retry(turn.id), dismiss: () => {} };
      body = (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-danger-ink" role="alert">
            {localizedErrorMessage(error)}
          </p>
          <div className="flex flex-wrap gap-2">
            {(past ? [] : errorActions(error)).map((action) => (
              <Button key={`${action.kind}${action.label}`} size="sm" className="max-sm:h-11" variant={action.kind === 'retry' ? 'primary' : 'default'} onClick={() => runErrorAction(action, error, control)}>
                {action.label}
              </Button>
            ))}
          </div>
        </div>
      );
    }
  } else if (turn.result?.kind === 'failed') {
    body = <Line text={turn.result.error ? localizedErrorMessage(turn.result.error) : m.failed} danger retry={past ? undefined : () => store.retry(turn.id)} m={m} />;
  } else if (turn.result?.kind === 'unchanged') {
    body = turn.result.outside ? (
      <p className="text-[14px] leading-relaxed text-ink" data-outside-all>
        {m.outsideAll}
      </p>
    ) : turn.result.layout ? (
      // A layout card as a kept thread saved it (k-0970): read only.
      <div className="flex flex-col gap-2" data-layout-kept-card>
        <p className="text-[14px] leading-relaxed text-ink">{pick(turn.result.summary)}</p>
        <section className="rounded-xl border border-line bg-surface p-3 sm:p-4">
          <header className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-ink-subtle">{m.proposalLayout}</h3>
            {turn.outcome === 'accepted' && <span className="rounded bg-ok-soft px-1.5 text-[11px] font-medium text-ok">{m.accepted}</span>}
            {(turn.outcome === 'discarded' || turn.outcome === 'replaced') && <span className="rounded bg-surface-sunken px-1.5 text-[11px] font-medium text-ink-muted">{turn.outcome === 'replaced' ? m.replaced : m.discarded}</span>}
          </header>
          <LayoutLines layout={turn.result.layout} words={layoutWords(m)} />
        </section>
      </div>
    ) : turn.result.answered ? (
      // Write the answer's card as a kept thread saved it (k-0971): read only.
      <div className="flex flex-col gap-2" data-answer-kept-card>
        <p className="text-[14px] leading-relaxed text-ink">{pick(turn.result.summary)}</p>
        <section className="rounded-xl border border-line bg-surface p-3 sm:p-4">
          <header className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-[12px] font-semibold uppercase tracking-wide text-ink-subtle">{turn.result.answered.mode === 'change' ? m.proposalAnswerChange : m.proposalAnswer}</h3>
            {turn.outcome === 'accepted' && <span className="rounded bg-ok-soft px-1.5 text-[11px] font-medium text-ok">{m.accepted}</span>}
            {(turn.outcome === 'discarded' || turn.outcome === 'replaced') && <span className="rounded bg-surface-sunken px-1.5 text-[11px] font-medium text-ink-muted">{turn.outcome === 'replaced' ? m.replaced : m.discarded}</span>}
          </header>
          <AnswerPreview proposal={turn.result.answered} m={m} />
        </section>
      </div>
    ) : (
      <p className="text-[14px] leading-relaxed text-ink">{pick(turn.result.summary) || m.unchanged}</p>
    );
  } else if (turn.result?.kind === 'proposal') {
    body = <ProposalCard turn={turn} proposal={turn.result.proposal} m={m} past={past} />;
  }
  return (
    <div className="flex items-start gap-2" data-turn="ai" data-status={turn.status} data-outcome={turn.outcome}>
      <SparkleIcon size={14} className="mt-1 shrink-0 text-accent" />
      <div className="min-w-0 flex-1">
        {turn.grounded ? (
          <p className="mb-1 text-[12px] leading-snug text-ink-subtle" data-grounded={turn.grounded} title={m.groundedTitle}>
            {m.groundedInNotes(turn.grounded)}
          </p>
        ) : null}
        {turn.followed?.length ? (
          <p className="mb-1 text-[12px] leading-snug text-ink-subtle" data-followed={turn.followed.length}>
            {(turn.mode === 'answer' ? m.answerFollowed : m.followed)(turn.followed.join(' · '))}
          </p>
        ) : null}
        {body}
        {turn.status !== 'working' && <SpentLine credits={turn.spent} className="mt-1" />}
      </div>
    </div>
  );
}

const layoutWords = (m: M) => ({ before: m.layoutNow, after: m.layoutAfter, item: m.layoutItem, whole: m.layoutWhole });

function Line({ text, danger, retry, m }: { text: string; danger?: boolean; retry?: () => void; m: M }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className={`text-[13px] ${danger ? 'text-danger-ink' : 'text-ink-muted'}`}>{text}</p>
      {retry && (
        <Button size="sm" className="max-sm:h-11" onClick={retry}>
          {m.tryAgain}
        </Button>
      )}
    </div>
  );
}

function ProposalCard({ turn, proposal, m, past }: { turn: AiTurn; proposal: ChatProposal; m: M; past: boolean }) {
  const side = sideOf(useUiLanguage());
  const store = useQuestionChat.getState();
  const pick = (t: { en: string; zh: string }) => (side === 'zh' ? t.zh || t.en : t.en || t.zh);
  // Re-read on every history move, so Undo goes once a later edit retires it.
  useWorksheetStore((s) => s.past.length + s.future.length * 1000);
  const summary = side === 'zh' ? proposal.summary.zh || proposal.summary.en : proposal.summary.en || proposal.summary.zh;
  const outcome = turn.outcome ?? 'open';
  const folded = outcome === 'replaced' || outcome === 'discarded';
  // Another tool or an edit changed what it would write over (k-0808 after k-0809): say so, offer Re-run / Discard, no Accept.
  useWorksheetStore((s) => s.worksheet);
  const fits = outcome !== 'open' || proposalFits(turn);
  const changed = outcome === 'stale' || !fits;
  const sides = turn.question?.paperSides ?? ['en'];
  return (
    <div className="flex flex-col gap-2">
      {summary && <p className="text-[14px] leading-relaxed text-ink">{summary}</p>}
      <section
        data-proposal={proposal.kind}
        className={`rounded-xl border bg-surface p-3 sm:p-4 ${outcome === 'open' ? 'border-accent/40 shadow-sm' : 'border-line'} ${folded ? 'opacity-70' : ''}`}
      >
        <header className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-[12px] font-semibold uppercase tracking-wide text-ink-subtle">{proposal.kind === 'draft' ? m.proposalDraft : proposal.kind === 'answer' ? (proposal.mode === 'change' ? m.proposalAnswerChange : m.proposalAnswer) : proposal.kind === 'layout' ? m.proposalLayout : m.proposalModify}</h3>
          {outcome === 'accepted' && <span className="rounded bg-ok-soft px-1.5 text-[11px] font-medium text-ok">{m.accepted}</span>}
          {outcome === 'discarded' && <span className="rounded bg-surface-sunken px-1.5 text-[11px] font-medium text-ink-muted">{m.discarded}</span>}
          {outcome === 'replaced' && <span className="rounded bg-surface-sunken px-1.5 text-[11px] font-medium text-ink-muted">{m.replaced}</span>}
        </header>
        {!folded &&
          (proposal.kind === 'draft' ? (
            <DraftPreview draft={proposal.draft} sides={sides} m={m} />
          ) : proposal.kind === 'answer' ? (
            <AnswerPreview proposal={proposal} m={m} />
          ) : proposal.kind === 'layout' ? (
            <>
              <LayoutLines layout={proposal} words={layoutWords(m)} />
              {proposal.wrote?.length ? (
                <div className="mt-2 text-[12.5px] leading-snug text-ink" data-layout-wrote>
                  <p className="font-medium text-ink-muted">{m.layoutWrote}</p>
                  {proposal.wrote.map((w) => (
                    <p key={w.label} className="mt-0.5 pl-3">
                      <span className="font-medium">{w.label}</span> {[w.text.en, w.text.zh].filter(Boolean).join(' / ')}
                    </p>
                  ))}
                </div>
              ) : null}
            </>
          ) : (
            <ChangeList proposal={proposal} fields={turn.question?.rewrite?.fields ?? []} sides={turn.question?.rewrite?.sides ?? sides} m={m} />
          ))}
        {outcome === 'open' && fits && proposal.kind === 'modify' && (proposal.warnings.length > 0 || proposal.termFixes.length > 0) && (
          <div className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-[12px] leading-snug text-warn-ink" role="note">
            {proposal.warnings.length > 0 && <div className="mb-0.5 font-semibold">{m.warnTitle}</div>}
            <ul className="space-y-0.5">
              {proposal.warnings.map((w, i) => (
                <li key={i} data-warning={w.code}>
                  {warningText(w, pick, (label) => {
                    const change = proposal.changes.find((c) => c.label === label);
                    return change ? fieldLabel(change, m) : label;
                  }, m)}
                </li>
              ))}
              {proposal.termFixes.map((f, i) => (
                <li key={`t${i}`} className="text-ink-muted" lang="zh-HK">
                  {m.termFixed(f.from, f.to)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {!folded && proposal.kind === 'answer' && proposal.keyCheck && (
          <p className="mt-3 rounded-lg bg-warn-soft px-3 py-2 text-[12px] leading-snug text-warn-ink" role="note" data-answer-key-check={proposal.keyCheck.ai}>
            {m.answerKeyCheck(proposal.keyCheck.key, proposal.keyCheck.ai)}
          </p>
        )}
        {!folded && proposal.kind === 'answer' && proposal.kept.length > 0 && (
          <p className="mt-2 text-[12px] leading-snug text-ink-muted" role="note" data-answer-kept={proposal.kept.length}>
            {m.answerKept(proposal.kept.map((label) => label || m.answerWhole).join(m.outsideSep))}
          </p>
        )}
        {!past && outcome === 'open' && !changed && proposal.kind === 'answer' && (
          <p className="mt-2 text-[12px] leading-snug text-ink-subtle">{proposal.mode === 'change' ? m.answerAfterAcceptChange : m.answerAfterAccept}</p>
        )}
        {!folded && proposal.kind === 'modify' && proposal.outside && proposal.outside.length > 0 && (
          <p className="mt-2 text-[12px] leading-snug text-ink-muted" role="note" data-proposal-outside>
            {m.outsideKept(proposal.outside.map((o) => (o.label === '' && o.kind === 'cell' ? m.outsideTable : o.label === '' && o.kind === 'diagram' ? m.outsideFigure : fieldLabel(o, m))).join(m.outsideSep))}
          </p>
        )}
        {!folded && proposal.kind === 'layout' && proposal.schemeOff?.length ? (
          <p className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-[12px] leading-snug text-warn-ink" role="note" data-layout-scheme-off>
            {m.layoutSchemeOff(proposal.schemeOff.join(m.outsideSep))}
          </p>
        ) : null}
        {changed && (
          <p className="mt-2 rounded-lg bg-warn-soft px-3 py-2 text-[12.5px] leading-snug text-warn-ink" role="note" data-proposal-changed>
            {m.stale}
          </p>
        )}
        {!past && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
          {outcome === 'accepted' && turn.undo?.live() && (
            <Button size="sm" className="max-sm:h-11" onClick={() => store.undo(turn.id)}>
              {m.undo}
            </Button>
          )}
          {changed && (
            <>
              <Button size="sm" className="max-sm:h-11" onClick={() => store.discard(turn.id)} data-chat-discard>
                {m.discard}
              </Button>
              <Button size="sm" variant="primary" className="max-sm:h-11" onClick={() => store.retry(turn.id)} data-chat-rerun>
                {m.rerun}
              </Button>
            </>
          )}
          {outcome === 'open' && !changed && (
            <>
              <Button size="sm" className="max-sm:h-11" onClick={() => store.discard(turn.id)} data-chat-discard>
                {m.discard}
              </Button>
              <Button size="sm" variant="primary" className="max-sm:h-11" onClick={() => store.accept(turn.id)} data-chat-accept>
                {m.accept}
              </Button>
            </>
          )}
        </div>
        )}
      </section>
    </div>
  );
}

/**
 * What the teacher should check, by the engine's code (Rewrite question's safeguards, k-0808):
 * an EDB term, a number or the option order a Reword moved, the key letter the AI now reads
 * (never moved for them), an answer or marking scheme that may no longer fit.
 */
function warningText(w: RewriteWarning, pick: (t: { en: string; zh: string }) => string, where: (label: string) => string, m: M): string {
  switch (w.code) {
    case 'term':
      return m.warnTerm(w.en, w.expected, w.found ?? '');
    case 'numbers':
      return m.warnNumbers(where(w.label), w.detail);
    case 'order':
      return m.warnOrder;
    case 'key':
      return m.warnKey(w.from, w.to);
    case 'answer':
      return m.warnAnswer(pick(w.why));
  }
}

// ---- Write the answer (k-0971): each part's answer, marking points and their marks ----

const sidesOf = (text: BiText | undefined): Side[] => (['en', 'zh'] as const).filter((side) => text && plain(text[side]).trim() !== '');

function BiLines({ text, m }: { text: BiText; m: M }) {
  const sides = sidesOf(text);
  const both = sides.length > 1;
  return (
    <>
      {sides.map((side) => (
        <p key={side} lang={side === 'zh' ? 'zh-HK' : 'en'} className="whitespace-pre-wrap break-words text-ink">
          {both && <span className="mr-1 text-[10px] font-semibold text-ink-subtle">{side === 'zh' ? m.chinese : m.english}</span>}
          {plain(text[side]).trim()}
        </p>
      ))}
    </>
  );
}

/** Which language the scheme's notation words print in: the paper's (English when it prints English). */
const notationSide = (scheme: MarkScheme): Side =>
  schemeRoutes(scheme).some((r) => routeGroups(r).some((g) => groupPoints(g).some((p) => plain(p.text.en).trim() !== ''))) ? 'en' : 'zh';

/**
 * A marking scheme as the paper prints it (u-ud5k): OR between routes, a group's heading
 * (underlined), "Any N of the following:" / n@, "[Mark the FIRST N only.]", each point with its
 * "/" alternatives and mark, "max: N"; then what it awards in all.
 */
function SchemeView({ scheme, m }: { scheme: MarkScheme; m: M }) {
  const side = notationSide(scheme);
  const words = (text: BiText) => plain(text[side]);
  const routes = schemeRoutes(scheme);
  return (
    <div className="space-y-1" data-answer-scheme={routes.length}>
      {routes.map((route, r) => (
        <div key={route.id} className="space-y-1">
          {r > 0 && <p className="text-[12px] font-bold text-ink" data-scheme-or>{words(MARK_SCHEME_WORDING.or)}</p>}
          {routeGroups(route).map((group) => {
            const points = groupPoints(group);
            const take = group.take && group.take > 0 ? group.take : undefined;
            const each = group.each && group.each > 0 ? group.each : undefined;
            return (
              <div key={group.id} className="space-y-0.5" data-scheme-group={points.length} data-scheme-take={take} data-scheme-max={group.max}>
                {group.heading && plain(group.heading[side]).trim() && (
                  <p className="text-[12.5px] font-medium text-ink underline">{words(group.heading)}</p>
                )}
                {(take !== undefined || each !== undefined) && (
                  <p className="text-[12px] text-ink-muted">
                    {words(take !== undefined ? MARK_SCHEME_WORDING.any(take) : MARK_SCHEME_WORDING.each)}
                    {each !== undefined && <span className="ml-1 font-medium">{words(MARK_SCHEME_WORDING.at(each))}</span>}
                  </p>
                )}
                {take !== undefined && group.firstOnly && <p className="text-[12px] italic text-ink-muted">{words(MARK_SCHEME_WORDING.firstOnly(take))}</p>}
                <ul className="space-y-1" data-answer-points={points.length}>
                  {points.map((point) => (
                    <li key={point.id} className="flex gap-2">
                      <div className="min-w-0 flex-1">
                        <BiLines text={point.text} m={m} />
                        {(point.alternatives ?? []).map((alt, i) => (
                          <div key={i} className="flex gap-1 text-ink-muted" data-scheme-alternative>
                            <span aria-hidden>/</span>
                            <div className="min-w-0 flex-1">
                              <BiLines text={alt} m={m} />
                            </div>
                          </div>
                        ))}
                      </div>
                      {each === undefined && <span className="shrink-0 text-[12px] font-medium text-ink-muted">({point.marks ?? 0})</span>}
                    </li>
                  ))}
                </ul>
                {typeof group.max === 'number' && group.max > 0 && (
                  <p className="text-right text-[12px] font-medium text-ink-muted">{words(MARK_SCHEME_WORDING.max(group.max))}</p>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <p className="text-[11px] text-ink-subtle" data-scheme-total={schemeMax(scheme)}>
        {m.answerSchemeTotal(schemeMax(scheme))}
      </p>
    </div>
  );
}

/** A changed scheme's two sides (u-ud5k): what the part has, faint, then what the card proposes. */
function SchemeBeforeAfter({ before, children, m }: { before?: React.ReactNode; children: React.ReactNode; m: M }) {
  if (!before) return <>{children}</>;
  return (
    <div className="space-y-1.5">
      <div className="rounded-md border border-dashed border-line px-2 py-1 opacity-75" data-answer-before>
        <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-subtle">{m.before}</div>
        {before}
      </div>
      <div className="rounded-md bg-accent-soft/40 px-2 py-1" data-answer-after>
        <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-subtle">{m.after}</div>
        {children}
      </div>
    </div>
  );
}

function AnswerItem({ answer, m }: { answer: ProposedAnswer; m: M }) {
  const fill = answer.fill;
  const label = [answer.label || m.answerWhole, answer.marks !== undefined ? m.marks(answer.marks) : ''].filter(Boolean).join(' · ');
  const before = answer.before;
  return (
    <li className="space-y-1.5 border-t border-line pt-2 text-[13px] leading-relaxed first:border-t-0 first:pt-0" data-answer-item={answer.status}>
      {/* An MC's one answer is the question's: no heading of its own. */}
      {answer.shape === 'written' && <div className="text-[11px] font-semibold text-ink-subtle">{label}</div>}
      {!fill ? (
        <p className="text-danger-ink" role="note">
          {m.answerNotWritten}
          {answer.notes.length ? `: ${answer.notes.join('; ')}` : ''}
        </p>
      ) : fill.shape === 'written' ? (
        <ul className="list-none space-y-1.5">
          {fill.answer && (
            <Row label={m.modelAnswer} m={m}>
              {before?.answer ? (
                <div className="space-y-1" data-answer-before-after>
                  {sidesOf(fill.answer).map((side) => (
                    <BeforeAfter key={side} side={side} tag={null} before={plain(before.answer![side]).trim()} after={plain(fill.answer![side]).trim()} m={m} />
                  ))}
                </div>
              ) : (
                <BiLines text={fill.answer} m={m} />
              )}
            </Row>
          )}
          {fill.scheme && !isSchemeEmpty(fill.scheme) && (
            <Row label={m.markingPoints} m={m}>
              <SchemeBeforeAfter before={before?.scheme && <SchemeView scheme={before.scheme} m={m} />} m={m}>
                <SchemeView scheme={fill.scheme} m={m} />
              </SchemeBeforeAfter>
            </Row>
          )}
        </ul>
      ) : (
        <ul className="list-none">
        <Row label={m.explanation} m={m}>
          {fill.explanation ? (
            <BiLines text={fill.explanation} m={m} />
          ) : (
            Object.entries(fill.rationales).map(([id, text]) => <BiLines key={id} text={text} m={m} />)
          )}
        </Row>
        </ul>
      )}
      {fill && answer.notes.length > 0 && (
        <p className="rounded-md bg-warn-soft px-2 py-1 text-[12px] leading-snug text-warn-ink" role="note" data-answer-notes>
          {answer.notes.join(' · ')}
        </p>
      )}
    </li>
  );
}

function AnswerPreview({ proposal, m }: { proposal: Pick<AnswerProposal, 'answers'>; m: M }) {
  return (
    <ol className="list-none space-y-2" data-answer-preview={proposal.answers.length}>
      {proposal.answers.map((answer) => (
        <AnswerItem key={answer.key} answer={answer} m={m} />
      ))}
    </ol>
  );
}

// ---- Draft: the whole question ----

/** `**bold**`, the draft's one markup, as the paper will print it. */
function Bold({ text }: { text: string }) {
  const parts = text.split(/\*\*([^*\n]+)\*\*/g);
  return <>{parts.map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>))}</>;
}

function Texts({ text, sides, m }: { text: BiDraft; sides: readonly Side[]; m: M }) {
  const both = sides.length > 1;
  return (
    <>
      {sides.map((side) =>
        text[side].trim() ? (
          <p key={side} lang={side === 'zh' ? 'zh-HK' : 'en'} className="whitespace-pre-wrap break-words text-ink">
            {both && <span className="mr-1 text-[10px] font-semibold text-ink-subtle">{side === 'zh' ? m.chinese : m.english}</span>}
            <Bold text={text[side]} />
          </p>
        ) : null,
      )}
    </>
  );
}

const LETTERS = 'ABCDEFGH';
const PART = 'abcdefgh';

function Row({ label, teacher, children, m }: { label: string; teacher?: boolean; children: React.ReactNode; m: M }) {
  return (
    <li className="text-[13px] leading-relaxed">
      <div className="flex flex-wrap items-baseline gap-1.5 text-[11px] font-medium text-ink-subtle">
        <span>{label}</span>
        {teacher && <span className="rounded bg-surface-sunken px-1 text-[10px]">{m.teacherOnly}</span>}
      </div>
      {children}
    </li>
  );
}

function DraftPreview({ draft, sides, m }: { draft: ItemDraft; sides: readonly Side[]; m: M }) {
  if (draft.kind === 'mcq') {
    return (
      <ol className="space-y-2" data-draft-preview="mc">
        <Row label={m.stem} m={m}>
          <Texts text={draft.stem} sides={sides} m={m} />
        </Row>
        {draft.statements.map((s, i) => (
          <Row key={`s${i}`} label={m.statement(`(${i + 1})`)} m={m}>
            <Texts text={s} sides={sides} m={m} />
          </Row>
        ))}
        {draft.options.map((o, i) => (
          <Row key={`o${i}`} label={`${m.option(LETTERS[i])}${i === draft.answerIndex ? ' ✓' : ''}`} m={m}>
            <div className={i === draft.answerIndex ? 'rounded-md bg-ok-soft/60 px-1.5' : ''} data-key={i === draft.answerIndex || undefined}>
              <Texts text={o} sides={sides} m={m} />
            </div>
          </Row>
        ))}
        <Row label={m.answerKey(LETTERS[draft.answerIndex] ?? '?')} teacher m={m}>
          {(draft.explanation.en || draft.explanation.zh) && (
            <div className="text-ink-muted">
              <Texts text={draft.explanation} sides={sides} m={m} />
            </div>
          )}
        </Row>
      </ol>
    );
  }
  return (
    <ol className="space-y-3" data-draft-preview="lq">
      <Row label={m.stem} m={m}>
        <Texts text={draft.stem} sides={sides} m={m} />
      </Row>
      {draft.parts.map((part, i) => (
        <li key={i} className="space-y-1.5 border-t border-line pt-2 text-[13px] leading-relaxed">
          <div className="flex items-baseline gap-2 text-[11px] font-medium text-ink-subtle">
            <span>{m.part(`(${PART[i] ?? i + 1})`)}</span>
            <span className="tabular-nums" data-part-marks={part.marks}>
              {m.marks(part.marks)}
            </span>
          </div>
          <Texts text={part.stem} sides={sides} m={m} />
          {(part.answer.en || part.answer.zh) && (
            <div className="rounded-md bg-surface-sunken px-2 py-1 text-ink-muted">
              <div className="text-[10px] font-semibold text-ink-subtle">
                {m.modelAnswer} · {m.teacherOnly}
              </div>
              <Texts text={part.answer} sides={sides} m={m} />
            </div>
          )}
          {part.points.length > 0 && (
            <div className="rounded-md bg-surface-sunken px-2 py-1 text-ink-muted" data-points={part.points.length}>
              <div className="text-[10px] font-semibold text-ink-subtle">
                {m.markingPoints} · {m.teacherOnly}
              </div>
              <ul className="space-y-1">
                {part.points.map((p, j) => (
                  <li key={j} className="flex gap-2">
                    <span className="min-w-0 flex-1">
                      <Texts text={p.text} sides={sides} m={m} />
                    </span>
                    <span className="shrink-0 tabular-nums">({p.marks})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}

// ---- Modify: what changes ----

function fieldLabel(field: Pick<RewriteField, 'kind' | 'label' | 'slotKind'>, m: M): string {
  switch (field.kind) {
    case 'stem':
      return m.stem;
    case 'option':
      return m.option(field.label);
    case 'statement':
      return m.statement(field.label);
    case 'part':
      return field.label ? m.part(field.label) : m.stem;
    case 'diagram':
      return field.label.replace(/^G(\d+) · (.*)$/, (_all, g: string, what: string) => m.figureText(g, what));
    case 'cell':
      return field.label.replace(/^T(\d+) · (\d+), (\d+)$/, (_all, t: string, r: string, c: string) => m.cell(t, r, c));
    case 'key': {
      const what =
        field.slotKind === 'explanation' || field.slotKind === 'rationale'
          ? m.keyExplanation
          : field.slotKind === 'schemePoint'
            ? m.keyPoint
            : field.slotKind === 'schemeLevel'
              ? m.keyLevel
              : field.slotKind === 'schemeEc'
                ? m.keyEc
                : m.keyAnswer;
      return field.label ? `${field.label} ${what}` : what;
    }
  }
}

function markLabel(c: MarkChange, m: M): string {
  return c.of === 'point' ? `${c.label} ${m.keyPoint} ${c.point ?? ''}`.trim() : m.part(c.label);
}

function ChangeList({ proposal, fields, sides, m }: { proposal: ModifyProposal; fields: readonly RewriteField[]; sides: readonly Side[]; m: M }) {
  const both = sides.length > 1;
  // A quick action changes printed words only: the answer and scheme are not its to edit.
  const editable = proposal.quick ? fields.filter((f) => f.kind !== 'key') : fields;
  const rest = Math.max(0, editable.length - proposal.changes.length);
  return (
    <div className="space-y-2" data-change-list>
      <ol className="space-y-2">
        {proposal.changes.map((change: RewriteChange) => (
          <Row key={change.path} label={fieldLabel(change, m)} teacher={change.kind === 'key'} m={m}>
            {sides.map((side) => {
              const before = plain(change.before[side]);
              const after = plain(change.after[side]);
              if (!before && !after) return null;
              const tag = both && <span className="mr-1 text-[10px] font-semibold text-ink-subtle">{side === 'zh' ? m.chinese : m.english}</span>;
              // A quick action rewrites whole sentences: the text before, then after, each whole (k-0808).
              if (proposal.quick) return <BeforeAfter key={side} side={side} tag={tag} before={before} after={after} m={m} />;
              return (
                <p key={side} lang={side === 'zh' ? 'zh-HK' : 'en'} className="whitespace-pre-wrap break-words text-ink">
                  {tag}
                  <Diff before={before} after={after} />
                </p>
              );
            })}
          </Row>
        ))}
        {proposal.answer && (
          <li className="text-[13px] font-medium text-ink" data-answer-move>
            {m.answerMoves(proposal.answer.from, proposal.answer.to)}
          </li>
        )}
        {proposal.marks.map((c) => (
          <li key={c.key} className="flex flex-wrap items-baseline gap-2 text-[13px] text-ink" data-mark-change={c.key}>
            <span className="text-[11px] font-medium text-ink-subtle">{markLabel(c, m)}</span>
            <span className="tabular-nums">
              <del className="rounded-sm bg-danger-soft text-danger-ink">{m.marks(c.from)}</del> → <ins className="rounded-sm bg-accent-soft text-accent-ink no-underline">{m.marks(c.to)}</ins>
            </span>
          </li>
        ))}
        {(proposal.tables ?? []).map((t) => (
          <li key={t.key} className="text-[13px] font-medium text-ink" data-table-change={t.key}>
            {m.tableReshaped(t.key.replace('T', ''), `${t.before.rows} × ${t.before.columns}`, `${t.after.rows} × ${t.after.columns}`)}
          </li>
        ))}
        {(proposal.diagrams ?? []).map((g) => (
          <li key={g.key} className="space-y-0.5 text-[13px] text-ink" data-diagram-change={g.key}>
            {g.lines.map((line, i) => (
              <p key={i} lang={sides[0] === 'zh' ? 'zh-HK' : 'en'} className="font-medium">
                {m.figureOp(g.key.replace('G', ''), sides[0] === 'zh' ? line.zh : line.en)}
              </p>
            ))}
            {g.looks.map((look) => (
              <p key={look} className="text-[12px] text-ink-subtle">
                {look}
              </p>
            ))}
          </li>
        ))}
      </ol>
      {rest > 0 && <p className="text-[12px] text-ink-subtle">{m.unchangedRest(rest)}</p>}
    </div>
  );
}

/**
 * One text as two lines (k-0808, a quick action's card): Before, the words taken out struck;
 * After, the words put in marked. Stacked, so it reads the same in a 400 px tab and on an iPhone.
 */
function BeforeAfter({ side, tag, before, after, m }: { side: Side; tag: React.ReactNode; before: string; after: string; m: M }) {
  const parts = before === after ? [{ op: 'same' as const, text: after }] : diffText(before, after);
  const lang = side === 'zh' ? 'zh-HK' : 'en';
  const label = 'mr-1.5 inline-block min-w-[3.25rem] text-[10px] font-semibold uppercase tracking-wide text-ink-subtle';
  return (
    <div className="space-y-0.5" data-before-after={side}>
      <p lang={lang} className="whitespace-pre-wrap break-words text-ink-muted" data-before>
        <span className={label}>{m.before}</span>
        {tag}
        {parts.map((part, i) =>
          part.op === 'ins' ? null : part.op === 'del' ? (
            <del key={i} data-diff-op="del" className="rounded-sm bg-danger-soft text-danger-ink decoration-danger-ink/60">
              {part.text}
            </del>
          ) : (
            <span key={i}>{part.text}</span>
          ),
        )}
      </p>
      <p lang={lang} className="whitespace-pre-wrap break-words text-ink" data-after>
        <span className={label}>{m.after}</span>
        {tag}
        {parts.map((part, i) =>
          part.op === 'del' ? null : part.op === 'ins' ? (
            <ins key={i} data-diff-op="ins" className="rounded-sm bg-accent-soft text-accent-ink no-underline">
              {part.text}
            </ins>
          ) : (
            <span key={i}>{part.text}</span>
          ),
        )}
      </p>
    </div>
  );
}

/** One text, before and after in one line: the words taken out struck, the words put in marked. */
function Diff({ before, after }: { before: string; after: string }) {
  if (before === after) return <span className="text-ink-muted">{after}</span>;
  return (
    <>
      {diffText(before, after).map((part, i) =>
        part.op === 'same' ? (
          <span key={i}>{part.text}</span>
        ) : part.op === 'del' ? (
          <del key={i} data-diff-op="del" className="rounded-sm bg-danger-soft text-danger-ink decoration-danger-ink/60">
            {part.text}
          </del>
        ) : (
          <ins key={i} data-diff-op="ins" className="rounded-sm bg-accent-soft text-accent-ink no-underline">
            {part.text}
          </ins>
        ),
      )}
    </>
  );
}
