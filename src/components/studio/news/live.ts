import { loadGlossary } from '@/glossary/load';
import { readLink } from '@/platform/newsLink';
import { readyOcrEngine } from '@/platform/ocr';
import { paperLanguage } from '@/settings/paperLanguage';
import { liveResolve } from '../panel/planFlow';
import { topicChatOf, useTopicChat } from '../topics/topicChat';
import { localTopicStorage } from '../topics/topicStorage';
import { createNewsStore } from './newsStore';

/** The app's one news sitting (k-1028): Settings' provider, the shell's link reader and offline OCR, and this computer's saved topics (k-1078). */
export const useNews = createNewsStore(
  {
    resolve: liveResolve,
    readLink,
    readPicture: async (bytes) => (await readyOcrEngine())?.read(bytes),
    topics: localTopicStorage(),
    chat: topicChatOf(useTopicChat),
    glossary: () => loadGlossary(),
  },
  paperLanguage,
);

// A change made in the last moments before the window closes is saved too.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => useNews.getState().flush());
