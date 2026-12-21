import { liveEnv } from '@/questionStudio/live';
import { paperLanguage } from '@/settings/paperLanguage';
import { createTwinStore } from './twinStore';

/**
 * The app's one Twin set (k-0983), over the studio's own provider, glossary, near-copy corpus
 * and picture reader (`liveEnv`), so a twin is written and checked exactly as a studio draft is.
 */
export const useTwins = createTwinStore(liveEnv, paperLanguage);
