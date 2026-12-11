'use client';

import { useEffect, useState } from 'react';
import { onStoreChange, worksheetStore } from '@/storage';

/**
 * The names of the teacher's other saved documents, for the bar's name to know which
 * words it shares with them (k-0762, `FittedName`'s `others`). Read from the index the
 * start screen lists; reread when another document is saved, renamed or removed, not on
 * the open document's own autosaves. Empty until read, and on any failure — the name then
 * just keeps its end.
 */
export function useLibraryNames(openId: string): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => {
      worksheetStore
        .list()
        .then((rows) => {
          if (live) setNames(rows.filter((row) => row.id !== openId).map((row) => row.title));
        })
        .catch(() => {});
    };
    load();
    const off = onStoreChange((change) => {
      if (change.kind === 'saved' && change.docId === openId) return;
      load();
    });
    return () => {
      live = false;
      off();
    };
  }, [openId]);
  return names;
}
