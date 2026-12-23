import { readLink } from '@/platform/newsLink';
import { readyOcrEngine } from '@/platform/ocr';
import { paperLanguage } from '@/settings/paperLanguage';
import { liveResolve } from '../panel/planFlow';
import { createNewsStore } from './newsStore';

/** The app's one news sitting (k-1028): Settings' provider, the shell's link reader and offline OCR. */
export const useNews = createNewsStore(
  {
    resolve: liveResolve,
    readLink,
    readPicture: async (bytes) => (await readyOcrEngine())?.read(bytes),
  },
  paperLanguage,
);
