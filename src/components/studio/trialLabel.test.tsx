import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QUESTION_STUDIO_MESSAGES } from './messages';
import { QuestionStudioScreen } from './QuestionStudioScreen';

// Which build this is, asked anew at each render. The screen pulls in most of the app (some 590 files), so it is
// imported once, up here, where loading it counts against no test's time limit: loading it inside the tests, once per
// build, took both past their 60 s on a busy machine (k-1040). How the real constants follow the build's flags is
// pinned in `platform/buildChannel.test.ts`.
const build = vi.hoisted(() => ({ release: false, main: false }));
vi.mock('@/platform/buildChannel', async (original) => ({
  ...(await original<typeof import('@/platform/buildChannel')>()),
  get RELEASE_BUILD() {
    return build.release;
  },
  get MAIN_BUILD() {
    return build.main;
  },
}));
afterEach(() => {
  build.release = false;
  build.main = false;
});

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

const draw = () => renderToStaticMarkup(createElement(QuestionStudioScreen, props));

describe("the Question studio screen's Trial label", () => {
  it('is drawn in a develop build', () => {
    const html = draw();
    expect(html).toContain(QUESTION_STUDIO_MESSAGES.title.en);
    expect(html).toContain(label);
  });

  it('is not drawn in a release build, where the studio itself is', () => {
    build.release = true;
    const html = draw();
    expect(html).toContain(QUESTION_STUDIO_MESSAGES.title.en);
    expect(html).not.toContain(label);
  });

  it('is not drawn in a build made from main either', () => {
    build.main = true;
    const html = draw();
    expect(html).toContain(QUESTION_STUDIO_MESSAGES.title.en);
    expect(html).not.toContain(label);
  });
});
