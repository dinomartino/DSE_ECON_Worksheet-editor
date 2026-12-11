'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import { useDialogNotices } from '@/components/ui/NoticeLayer';
import { FEEDBACK_MESSAGES } from '@/components/feedback/messages';
import { ScreenshotField } from '@/components/feedback/ScreenshotField';
import {
  copyScreenshot,
  imageFromClipboard,
  keyboardOs,
  prepareScreenshot,
  releaseScreenshot,
  screenshotProblem,
  screenshotType,
  type Screenshot,
} from '@/feedback/screenshot';
import { useMessages } from '@/i18n/language';
import { notify } from '@/store/notices';
import { devReportAvailable } from './available';
import { DEV_REPORT_MESSAGES } from './devReport.messages';
import { exportDevReport } from './exportDevReport';
import { devLog } from './log';
import { liveDom } from './snapshot';

/** Whether this build shows the tool (read after mounting: the static build has no window). */
export function useDevReportAvailable(): boolean {
  return useSyncExternalStore(noSubscribe, devReportAvailable, () => false);
}
const noSubscribe = () => () => undefined;

const INPUT =
  'rounded-lg border border-line bg-surface px-2.5 text-[13px] text-ink outline-none transition-colors placeholder:text-ink-subtle focus:border-accent focus:ring-2 focus:ring-accent/25';

/**
 * Export for troubleshooting (u-tu9w, develop builds only): a note on what looks wrong, an
 * optional screenshot (paste, drop or choose: the feedback dialog's field), and one .zip.
 * What was on screen is read as the dialog opens, before it covers anything.
 * Pass a stable `onClose`: `Dialog` re-focuses its panel when it changes.
 */
export function DevReportDialog({ onClose }: { onClose: () => void }) {
  const m = useMessages(DEV_REPORT_MESSAGES);
  const f = useMessages(FEEDBACK_MESSAGES);
  const notices = useDialogNotices();
  // Before this dialog is on the page: the focus and dialogs the person was looking at.
  const [dom] = useState(() => liveDom());
  const [counts] = useState(() => {
    const entries = devLog().list();
    return { lines: entries.length, problems: entries.filter((e) => e.kind === 'error' || e.kind === 'warning' || e.kind === 'export').length };
  });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [screenshot, setScreenshot] = useState<Screenshot | undefined>();
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const os = useMemo(() => keyboardOs(typeof navigator === 'undefined' ? '' : navigator.userAgent), []);
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => noteRef.current?.focus(), []);
  useEffect(() => () => releaseScreenshot(screenshot), [screenshot]);

  const attach = useCallback(
    async (file: Blob & { name?: string }) => {
      const problem = screenshotProblem(file);
      if (problem) {
        notices.notify({ id: 'dev-report-error', tone: 'error', body: problem === 'tooLarge' ? f.screenshotTooLarge : f.screenshotNotImage });
        return;
      }
      notices.dismiss('dev-report-error');
      setReading(true);
      try {
        const type = screenshotType(file);
        setScreenshot(await prepareScreenshot(file.type ? file : new Blob([file], { type })));
      } catch {
        notices.notify({ id: 'dev-report-error', tone: 'error', body: f.screenshotUnreadable });
      } finally {
        setReading(false);
      }
    },
    [f, notices],
  );

  // Paste an image anywhere in the dialog (text pasted into the note stays text).
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const image = imageFromClipboard(event.clipboardData);
      if (!image) return;
      const inField = event.target instanceof Element && event.target.closest('textarea, input');
      if (inField && event.clipboardData?.types.includes('text/plain')) return;
      event.preventDefault();
      void attach(image);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [attach]);

  const dragProps = {
    onDragOver: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'copy';
      setDragging(true);
    },
    onDragLeave: (event: React.DragEvent) => {
      if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
      setDragging(false);
    },
    onDrop: (event: React.DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      setDragging(false);
      const file = event.dataTransfer.files[0];
      if (file) void attach(file);
    },
  };

  const run = async () => {
    setBusy(true);
    notices.dismiss('dev-report-error');
    try {
      const done = await exportDevReport(note, screenshot, { dom });
      if (!done) return;
      notify({ id: 'dev-report', tone: 'success', body: m.exported(done.saved.name ?? done.saved.path ?? `${done.built.folder}.zip`) });
      onClose();
    } catch {
      notices.notify({ id: 'dev-report-error', tone: 'error', body: m.exportFailed });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      noticeScope={notices.scope}
      title={m.title}
      description={m.description}
      width={540}
      onClose={onClose}
      footer={
        <>
          <Button variant="subtle" onClick={onClose}>
            {m.cancel}
          </Button>
          <Button variant="primary" onClick={() => void run()} disabled={busy} data-dev-report-export>
            {busy ? m.exporting : m.exportButton}
          </Button>
        </>
      }
    >
      <div className="space-y-5 px-5 py-5" data-dev-report data-print-hide {...dragProps}>
        <div className="flex items-center gap-2 text-[12px] text-ink-muted">
          <span title={m.devTitle} className="shrink-0 rounded border border-dashed border-line-strong px-1 text-[10px] font-medium uppercase tracking-wide text-ink-subtle">
            {m.dev}
          </span>
          <span>{m.logged(counts.lines, counts.problems)}</span>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink">
            {m.note} <span className="font-normal text-ink-muted">{m.noteOptional}</span>
          </span>
          <textarea
            ref={noteRef}
            rows={5}
            value={note}
            placeholder={m.notePlaceholder}
            onChange={(event) => setNote(event.target.value)}
            className={`${INPUT} scroll-slim resize-y py-2 leading-relaxed`}
            data-dev-report-note
          />
        </label>

        <ScreenshotField
          // The feedback field's words, but this one stays on this computer (no GitHub).
          m={{ ...f, screenshotPrivacy: m.shotNote }}
          os={os}
          screenshot={screenshot}
          reading={reading}
          dragging={dragging}
          onChoose={(file) => void attach(file)}
          onCopy={() => {
            if (screenshot) void copyScreenshot(screenshot).catch(() => undefined);
          }}
          onRemove={() => setScreenshot(undefined)}
        />

        <p className="text-[12px] leading-relaxed text-ink-subtle">{m.includes}</p>
      </div>
    </Dialog>
  );
}
