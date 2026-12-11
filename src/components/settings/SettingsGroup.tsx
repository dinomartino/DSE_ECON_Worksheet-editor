'use client';

import type { ReactNode } from 'react';

/**
 * One sub-section of a Settings tab (k-0765): a sub-heading, an optional line under it, then
 * its fields. A tab that holds several things (AI: credits, own key, your AI app,
 * translation; Language & terms) is a run of these, each after a rule. `id` is the anchor
 * an "On this page" link and a deep link scroll to.
 */
export function SettingsGroup({
  id,
  title,
  description,
  first = false,
  className = '',
  children,
}: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  /** The tab's first group: no rule above it. */
  first?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const headingId = id ? `${id}-heading` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={`${first ? '' : 'border-t border-line pt-5'} ${className}`}
    >
      <h4 id={headingId} className="text-sm font-semibold text-ink">
        {title}
      </h4>
      {description !== undefined && <p className="mt-0.5 max-w-[640px] text-xs text-ink-muted">{description}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** The anchor of a part shown inside a tab (`SettingsSectionDef.within`). */
export const partAnchor = (id: string) => `settings-part-${id}`;

/**
 * Scrolls a sub-section to the top of the pane's own scroll area. Not `scrollIntoView`: that
 * also scrolls every ancestor, which slid the dialog's tab rail out of view with it.
 */
export function scrollToGroup(id: string): void {
  if (typeof document === 'undefined') return;
  const target = document.getElementById(id);
  if (!target) return;
  let pane = target.parentElement;
  while (pane && !(pane.scrollHeight > pane.clientHeight && /auto|scroll/.test(getComputedStyle(pane).overflowY)))
    pane = pane.parentElement;
  if (!pane) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const top = target.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - 12;
  pane.scrollTo({ top, behavior: reduce ? 'auto' : 'smooth' });
}
