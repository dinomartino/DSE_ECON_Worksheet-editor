import { createIdbPictureStore, pictureId, type PictureStore } from '@/components/studio/chat/chatPictures';

/**
 * The pages imported pictures were cut from (k-0670b), kept for ✦ Recreate as diagram, which
 * sends the whole page as context beside the picture. A page is ~100 KB, so it never goes in
 * the document (the ~5 MB localStorage the worksheets live in): it goes to IndexedDB
 * `econ-page-pictures` (the chat pictures' store, its own database), and the picture holds
 * its key (`ImageBlock.pagePicture`). The id is the page's own fingerprint: a page with three
 * pictures is kept once.
 *
 * A page is kept `PAGE_KEEP_DAYS` from its last import, then tidied at the next import. A
 * picture whose page is gone, or a file opened on another computer, is sent alone, and the
 * dialog says so.
 */
export const PAGES_DB = 'econ-page-pictures';
export const PAGE_KEEP_DAYS = 120;

let shared: PictureStore | undefined;
const pageStore = (): PictureStore => (shared ??= createIdbPictureStore(globalThis.indexedDB, Date.now, PAGES_DB));

let tidied = false;

/** A blob as a `data:` URL, read the same in a browser, the desktop shell and a test. */
async function dataUrlOf(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
}

/** Keeps a page (JPEG); its key, or null when it could not be kept (no IndexedDB, full). */
export async function keepPagePicture(blob: Blob, store: PictureStore = pageStore(), now: () => number = Date.now): Promise<string | null> {
  try {
    const dataUrl = await dataUrlOf(blob);
    const id = pictureId(dataUrl);
    if (!(await store.putAll(new Map([[id, dataUrl]])))) return null;
    if (!tidied) {
      tidied = true;
      void store.prune(new Set([id]), now() - PAGE_KEEP_DAYS * 86_400_000);
    }
    return id;
  } catch {
    return null;
  }
}

/** The page a picture was cut from, when it is still kept. */
export async function pagePictureOf(key: string, store: PictureStore = pageStore()): Promise<string | undefined> {
  const found = await store.getAll([key]).catch(() => undefined);
  return found?.get(key);
}
