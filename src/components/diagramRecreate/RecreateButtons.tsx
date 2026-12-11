'use client';

import { TOOLBAR_BTN, TOOLBAR_IDLE } from '@/components/preview/FormatToolbar';
import { useMessages } from '@/i18n/language';
import type { DiagramBlock, ImageBlock } from '@/model/types';
import { useAppDialogs } from '@/store/appDialogs';
import { RECREATE_MESSAGES } from './messages';
import { useRecreate } from './recreateStore';
import { useRecreateOn } from './useRecreateOn';

/**
 * The figure bar's doors (k-0670): a selected picture gets "✦ Recreate as diagram"; a diagram
 * recreated from a picture gets "Restore picture". Drawn only where the feature is on
 * (`useRecreateOn`: a develop build, the studio switch, an editable paper).
 */
export function RecreateBarButtons({ block }: { block: ImageBlock | DiagramBlock }) {
  const on = useRecreateOn();
  const m = useMessages(RECREATE_MESSAGES);
  if (!on) return null;
  if (block.kind === 'image') {
    if (!/^data:image\//.test(block.src)) return null;
    return (
      <button type="button" data-print-hide title={m.recreateTitle} className={`${TOOLBAR_BTN} ${TOOLBAR_IDLE}`} onClick={() => useRecreate.getState().start(block.id)}>
        {m.recreate}
      </button>
    );
  }
  if (!block.fromPicture) return null;
  return (
    <button
      type="button"
      data-print-hide
      title={m.restoreTitle}
      className={`${TOOLBAR_BTN} ${TOOLBAR_IDLE}`}
      onClick={() => {
        if (useRecreate.getState().restore(block.id)) useAppDialogs.getState().notify(m.restored);
      }}
    >
      {m.restore}
    </button>
  );
}
