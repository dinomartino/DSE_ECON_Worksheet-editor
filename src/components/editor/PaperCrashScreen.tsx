'use client';

import { Component, type ReactNode } from 'react';
import { HOST_MESSAGES } from '@/app/messages';
import { Button } from '@/components/ui';
import { useMessages } from '@/i18n/language';

/**
 * Around the editor: a paper whose content stops the page shows this instead of a blank window,
 * with the way back to the papers. Another paper opened (`paperId`) starts afresh.
 */
export class PaperCrashBoundary extends Component<
  { paperId: string; onHome: () => void; children: ReactNode },
  { failed: boolean; paperId: string }
> {
  state = { failed: false, paperId: this.props.paperId };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(props: { paperId: string }, state: { failed: boolean; paperId: string }) {
    return props.paperId === state.paperId ? null : { failed: false, paperId: props.paperId };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return <PaperCrashScreen onHome={this.props.onHome} onRetry={() => this.setState({ failed: false })} />;
  }
}

export function PaperCrashScreen({ onHome, onRetry }: { onHome: () => void; onRetry: () => void }) {
  const m = useMessages(HOST_MESSAGES);
  return (
    <div className="flex h-full items-center justify-center bg-desk p-6" role="alert" data-paper-crashed>
      <div className="max-w-md space-y-4 rounded-xl border border-line bg-surface-raised p-6">
        <h1 className="text-lg font-semibold text-ink">{m.crashedTitle}</h1>
        <p className="text-sm text-ink-muted">{m.crashedBody}</p>
        <div className="flex gap-2">
          <Button variant="primary" autoFocus onClick={onHome}>
            {m.crashedHome}
          </Button>
          <Button onClick={onRetry}>{m.crashedRetry}</Button>
        </div>
      </div>
    </div>
  );
}
