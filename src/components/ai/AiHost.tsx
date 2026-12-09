'use client';

import { OWN_KEY_AI_ENABLED } from '@/platform/ownKeyAi';
import { useEffect } from 'react';
import { openAi, openChecks } from '@/assist/menuStore';
import { isModalLayerOpen } from '@/components/ui/modalLayer';
import { isEditableFocused, isMacPlatform } from '@/components/settings/shortcut';
import { useWorksheetStore } from '@/store/worksheetStore';
import { AiBar } from './AiBar';
import { AiMenu } from './AiMenu';
import { RewriteDialog } from '@/components/rewrite/RewriteDialog';
import { QuestionChatDialog } from '@/components/questionChat/QuestionChatDialog';
import { LqDraftDialog } from '@/components/lqDraft/LqDraftDialog';
import { shouldOpenAi } from './shortcut';
// Every verb registers itself on import.
import '@/assist/verbs';

/** Mounted once in `EditorApp`: the AI menu, the run bar, ✦ Rewrite question's dialog, the question chat (u-x2xl), and the one ⌘J / Ctrl+J listener.
 *  A release build mounts them too, for the rules-only checks (k-0693): ⌘J opens `openChecks`. */
export function AiHost() {
  useEffect(() => {
    const mac = isMacPlatform();
    const onKeyDown = (event: KeyboardEvent) => {
      const ctx = {
        mac,
        modalOpen: isModalLayerOpen(),
        editableFocused: isEditableFocused(),
        readOnly: useWorksheetStore.getState().readOnly,
      };
      if (!shouldOpenAi(event, ctx)) return;
      event.preventDefault();
      if (OWN_KEY_AI_ENABLED) openAi();
      else openChecks();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <AiMenu />
      <AiBar />
      {OWN_KEY_AI_ENABLED && <RewriteDialog />}
      {OWN_KEY_AI_ENABLED && <QuestionChatDialog />}
      {OWN_KEY_AI_ENABLED && <LqDraftDialog />}
    </>
  );
}
