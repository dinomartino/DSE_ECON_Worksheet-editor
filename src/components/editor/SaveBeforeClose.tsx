'use client';

import { Button } from '@/components/ui';
import { Dialog } from '@/components/ui/Dialog';
import { useMessages } from '@/i18n/language';
import { cancelClose, closeWithoutSaving, saveAndClose, useCloseDialog, type CloseStep } from '@/desktop/closeGuard';
import { SAVE_BEFORE_CLOSE_MESSAGES } from './SaveBeforeClose.messages';

/**
 * The desktop app's question on closing the window or quitting with unsaved edits, as Word
 * asks it (k-0831, `src/desktop/closeGuard.ts`): Save (the default, Enter) writes the paper and
 * closes, Don't Save closes without it, Cancel or Esc stays. Shown only while the guard asks.
 */
export function SaveBeforeClose({ flush }: { flush: () => Promise<void> }) {
  const { step, name } = useCloseDialog();
  return (
    <SaveBeforeCloseView
      step={step}
      name={name}
      onSave={() => void saveAndClose(flush)}
      onDontSave={closeWithoutSaving}
      onCancel={cancelClose}
    />
  );
}

/** The dialog itself, from its state (tests render this). */
export function SaveBeforeCloseView({
  step,
  name,
  onSave,
  onDontSave,
  onCancel,
}: {
  step: CloseStep;
  name?: string;
  onSave: () => void;
  onDontSave: () => void;
  onCancel: () => void;
}) {
  const m = useMessages(SAVE_BEFORE_CLOSE_MESSAGES);
  if (step === 'closed') return null;
  const saving = step === 'saving';
  return (
    <Dialog
      title={m.title(name ?? m.untitled)}
      onClose={onCancel}
      width={460}
      footer={
        <>
          <Button className="mr-auto" onClick={onDontSave} disabled={saving} data-close-choice="dont-save">
            {m.dontSave}
          </Button>
          <Button onClick={onCancel} disabled={saving} data-close-choice="cancel">
            {m.cancel}
          </Button>
          <Button
            variant="primary"
            autoFocus
            onClick={onSave}
            disabled={saving}
            data-close-choice="save"
          >
            {saving ? m.saving : m.save}
          </Button>
        </>
      }
    >
      <div className="px-5 py-5" data-print-hide>
        <p className={`text-sm ${step === 'failed' ? 'text-warn-ink' : 'text-ink'}`} role={step === 'failed' ? 'alert' : undefined}>
          {step === 'failed' ? m.failed : m.body}
        </p>
      </div>
    </Dialog>
  );
}
