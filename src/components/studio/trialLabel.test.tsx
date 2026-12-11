import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { QUESTION_STUDIO_MESSAGES } from './messages';

/**
 * The Question studio screen's "Trial" label (k-0859, u-87hs): the studio itself is on in every
 * build since 1.0.0, but the label (its tooltip speaks of the trial kit) belongs to the maker's
 * trial and is drawn in a develop build only. The kit's own block is covered in
 * `settings/sections/aiSection/TrialKitBlock.test.tsx`.
 */
const props = {
  summaries: [],
  onHome: () => {},
  onOpenWorksheet: () => {},
  onOpenDocument: () => {},
  onError: () => {},
};
// The label is a pill of its own, so its text sits between two tags: matched with them, a longer
// word that merely contains it cannot pass.
const label = `>${QUESTION_STUDIO_MESSAGES.trial.en}<`;

describe("the Question studio screen's Trial label", () => {
  it('is drawn in a develop build', async () => {
    const { QuestionStudioScreen } = await import('./QuestionStudioScreen');
    const html = renderToStaticMarkup(createElement(QuestionStudioScreen, props));
    expect(html).toContain(QUESTION_STUDIO_MESSAGES.title.en);
    expect(html).toContain(label);
  }, 60_000);

  it('is not drawn in a release build, where the studio itself is', async () => {
    vi.stubEnv('NEXT_PUBLIC_RELEASE_BUILD', '1');
    vi.resetModules();
    try {
      const { QuestionStudioScreen } = await import('./QuestionStudioScreen');
      const html = renderToStaticMarkup(createElement(QuestionStudioScreen, props));
      expect(html).toContain(QUESTION_STUDIO_MESSAGES.title.en);
      expect(html).not.toContain(label);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  }, 60_000);
});
