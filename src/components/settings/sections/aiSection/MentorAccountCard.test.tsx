import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { creditsFor, importCheckJob, roundCredits, studioJob, textTokens, translateJob, usdFor } from '@/ai/credits';
import { aiErrorInfo, describeHttpError } from '@/ai/errors';
import { localizedErrorMessage } from '@/components/ai/errorCopy';
import { CreditEstimateLine } from '@/components/ai/CreditEstimate';
import { AI_UI_MESSAGES } from '@/components/ai/messages';
import { errorActions } from '@/components/ai/errorActions';
import { resolveMessages } from '@/i18n/catalogue';
import { UiLanguageOverride } from '@/i18n/language';
import { assistMessages } from '@/assist/text';
import type { MentorState } from '@/settings/mentorAccount';
import { FAKE_BUY } from '@/ai/fakeMentor';
import type { MentorBuy } from '@/ai/mentor';
import { AI_SETTINGS } from '@/settings/aiSettings';
import { AiSectionView } from './AiSectionView';
import { initialAiSetup } from './aiSetup';
import { MentorAccountCard, formatCredits, type MentorCardActions } from './MentorAccountCard';
import type { AiSectionActions } from './AiSection';

/** The DSEcon Mentor account in Settings → AI, the credit line and its errors' buttons (k-0519). */

const actions = new Proxy({}, { get: () => () => undefined }) as MentorCardActions;
const zh = (el: ReactElement) => renderToStaticMarkup(createElement(UiLanguageOverride.Provider, { value: 'zh-HK' }, el));
const card = (state: MentorState, inUse = true) => createElement(MentorAccountCard, { state, inUse, actions });
const SIGNED_IN: Extract<MentorState, { kind: 'signedIn' }> = {
  kind: 'signedIn',
  loading: false,
  account: {
    credits: 3456.7,
    status: 'on',
    rates: { inputPerM: 1170, outputPerM: 5850 },
    trialCredits: 900,
    packs: [{ priceHkd: 50, credits: 4170 }, { priceHkd: 100, credits: 8560 }],
    extraPct: 10,
    buyUrl: 'https://dseconmentor.com/account#ai-credits',
    pricingUrl: 'https://dseconmentor.com/pricing#ai-credits',
  },
};

describe('MentorAccountCard', () => {
  it('signed out: what it is, Sign in, Prices, and where the text goes', () => {
    const html = renderToStaticMarkup(card({ kind: 'signedOut' }));
    expect(html).toContain('data-mentor-account="signedOut"');
    expect(html).toContain('Sign in with DSEcon Mentor');
    expect(html).toContain('free trial credits');
    expect(html).toContain('never your text');
  });

  it('signed out by Mentor with an own key saved: offers it and says who may charge, in both languages (k-1109)', () => {
    const el = createElement(MentorAccountCard, { state: { kind: 'signedOut', error: aiErrorInfo('signedOut', 'mentor') }, inUse: true, ownKey: { name: 'DeepSeek', use: () => {} }, actions });
    const html = renderToStaticMarkup(el);
    expect(html).toContain('data-mentor-own-key-offer');
    expect(html).toContain('DeepSeek may charge you');
    expect(html).toContain('Sign in with DSEcon Mentor');
    expect(html).not.toContain('role="alert"');
    expect(zh(el)).toContain('改用自己的 API key（DeepSeek）');
  });

  it('signing in: the code to check, Open the page again and Cancel', () => {
    const html = renderToStaticMarkup(card({ kind: 'linking', code: 'ABCD-1234', verifyUrl: 'https://www.dseconmentor.com/link?code=ABCD-1234' }));
    expect(html).toContain('the code is ABCD-1234');
    expect(html).toContain('Open the page again');
    expect(html).toContain('Cancel');
  });

  it('signed in and in use: credits left (rounded down), Buy credits, Sign out', () => {
    const html = renderToStaticMarkup(card(SIGNED_IN));
    expect(html).toContain('3,456 credits left');
    expect(html).toContain('Credit packs: HK$50 · 4,170 credits / HK$100 · 8,560 credits');
    expect(html).not.toMatch(/at cost|no profit/i);
    expect(html).toContain('Gemini Helium');
    expect(html).toContain('Buy credits');
    expect(html).toContain('Sign out');
    expect(html).not.toContain('Use my DSEcon Mentor account');
  });

  it('Sign out is red at rest, not grey text (k-0524, u-fs5v), in both languages', () => {
    for (const html of [renderToStaticMarkup(card(SIGNED_IN)), zh(card(SIGNED_IN))]) {
      const button = html.match(/<button[^>]*data-mentor-sign-out[^>]*>([^<]*)</);
      expect(button?.[0]).toMatch(/bg-danger-soft/);
      expect(button?.[0]).toMatch(/text-danger-ink/);
      expect(button?.[0]).not.toMatch(/text-ink-muted/);
      expect(['Sign out', '登出']).toContain(button?.[1]);
    }
  });

  it('signed in but an own key in use: offers to switch back', () => {
    const html = renderToStaticMarkup(card(SIGNED_IN, false));
    expect(html).toContain('AI uses your own key now.');
    expect(html).toContain('Use my DSEcon Mentor account');
  });

  it('a paused or switched-off service says so', () => {
    expect(renderToStaticMarkup(card({ ...SIGNED_IN, account: { ...SIGNED_IN.account!, status: 'paused' } }))).toContain('paused for today');
    expect(renderToStaticMarkup(card({ ...SIGNED_IN, account: { ...SIGNED_IN.account!, status: 'off' } }))).toContain('switched off');
  });

  it('a denied sign-in and a failed credits read say so', () => {
    expect(renderToStaticMarkup(card({ kind: 'signedOut', reason: 'denied' }))).toContain('Sign-in was not allowed.');
    const failed = renderToStaticMarkup(card({ ...SIGNED_IN, error: aiErrorInfo('serviceDown', 'mentor') }));
    expect(failed).toContain('paused or switched off');
    expect(failed).toContain('Refresh');
  });

  it('中文', () => {
    expect(zh(card({ kind: 'signedOut' }))).toContain('以 DSEcon Mentor 登入');
    const html = zh(card(SIGNED_IN));
    expect(html).toContain('尚餘 3,456 點');
    expect(html).toContain('購買點數');
    expect(html).toContain('登出');
  });

  it('a sign-out Mentor could not confirm: signed out here, and where to end it (k-0521 F9)', () => {
    const state: MentorState = { kind: 'signedOut', revokeFailed: { accountUrl: 'https://dseconmentor.com/account#ai-credits' } };
    const html = renderToStaticMarkup(card(state));
    expect(html).toContain('data-mentor-revoke-failed');
    expect(html).toContain('role="alert"');
    expect(html).toContain('the sign-in still works there');
    expect(html).toContain('Econ Studio sign-ins');
    expect(html).toContain('Open my account');
    expect(zh(card(state))).toContain('「Econ Studio 登入」');
    expect(renderToStaticMarkup(card({ kind: 'signedOut' }))).not.toContain('data-mentor-revoke-failed');
  });

  it('web: a shared-computer choice before Sign in, and how long the browser keeps it (k-0521 F15)', () => {
    const web = (state: MentorState, kept: 'browser' | 'tab' | null) => renderToStaticMarkup(createElement(MentorAccountCard, { state, inUse: true, actions, web: { kept } }));
    expect(web({ kind: 'signedOut' }, null)).toContain('Shared computer: keep me signed in only in this tab');
    expect(web(SIGNED_IN, 'browser')).toContain('for 14 days of no use');
    expect(web(SIGNED_IN, 'tab')).toContain('closing it signs you out');
    // Desktop: the keychain, no choice and no line.
    expect(renderToStaticMarkup(card({ kind: 'signedOut' }))).not.toContain('data-mentor-tab-only');
    expect(renderToStaticMarkup(card(SIGNED_IN))).not.toContain('data-mentor-kept');
  });

  it('a balance below zero and a refused trial say so (CONTRACT v1.3)', () => {
    const html = renderToStaticMarkup(card({ ...SIGNED_IN, account: { ...SIGNED_IN.account!, credits: -12.5, trialRefused: true } }));
    expect(html).toContain('-13 credits left');
    expect(html).toContain('data-mentor-negative');
    expect(html).toContain('No free trial on this account.');
    expect(renderToStaticMarkup(card(SIGNED_IN))).not.toContain('data-mentor-negative');
    expect(zh(card({ ...SIGNED_IN, account: { ...SIGNED_IN.account!, credits: -1, trialRefused: true } }))).toContain('這個帳戶沒有免費試用');
  });

  it('an admin account (CONTRACT v1.9, k-0769): unlimited instead of the credits left, no buying, in both languages', () => {
    const admin = (credits: number, buy?: MentorBuy) => card({ ...SIGNED_IN, account: { ...SIGNED_IN.account!, credits, unlimited: true, ...(buy ? { buy } : {}) } });
    for (const el of [admin(0), admin(-3), admin(992.3, FAKE_BUY)]) {
      const html = renderToStaticMarkup(el);
      expect(html).toContain('data-mentor-unlimited');
      expect(html).toContain('Admin account: unlimited credits');
      expect(html).not.toContain('credits left');
      expect(html).not.toContain('Buy credits');
      expect(html).not.toContain('Credit packs');
      expect(html).not.toContain('data-mentor-negative');
      expect(html).toContain('Sign out');
    }
    const zhHtml = zh(admin(0));
    expect(zhHtml).toContain('管理員帳戶：不限點數');
    expect(zhHtml).not.toContain('尚餘');
    expect(renderToStaticMarkup(card(SIGNED_IN))).not.toContain('data-mentor-unlimited');
  });

  it('notes grounding (CONTRACT v1.10, k-0806): one line only when Mentor offers it, desktop only said so', () => {
    const with_ = (grounding: 'on' | 'desktop_only') => card({ ...SIGNED_IN, account: { ...SIGNED_IN.account!, unlimited: true, grounding } });
    expect(renderToStaticMarkup(with_('on'))).toContain('data-mentor-grounding="on"');
    expect(renderToStaticMarkup(with_('desktop_only'))).toContain('works in the desktop app only');
    expect(zh(with_('desktop_only'))).toContain('只限桌面版');
    expect(renderToStaticMarkup(card(SIGNED_IN))).not.toContain('data-mentor-grounding');
  });

  it("Mentor's v1.3 errors read in 中文 too", () => {
    const relay = (status: number, body: Record<string, unknown>) => describeHttpError('mentor', status, body, new Headers(), {});
    const cases = [
      [relay(504, { error: 'deadline', charged: 41.2, balance: 700 }), '已扣除 41 點'],
      [relay(504, { error: 'deadline' }), '已扣除所用的點數'],
      [relay(409, { error: 'duplicate_request', state: 'done' }), '已傳送過一次'],
      [relay(503, { error: 'limits_unavailable' }), '暫時出現問題'],
      [relay(402, { error: 'insufficient_credits', balance: -3 }), '低於零'],
    ] as const;
    for (const [info, words] of cases) expect(localizedErrorMessage(info, 'zh-HK'), info.message).toContain(words);
  });

  const BUY: MentorBuy = {
    minHkd: 50,
    maxHkd: 1000,
    quickPicks: FAKE_BUY.quickPicks,
    urlTemplate: FAKE_BUY.urlTemplate,
    terms: { stripeFee: FAKE_BUY.stripeFee, extraPct: 10, creditsPerHkd: 100 },
    studioWorksheet: 280,
  };
  const WITH_BUY: MentorState = { ...SIGNED_IN, account: { ...SIGNED_IN.account!, buy: BUY } };

  it('v1.4: quick picks, an amount box and the live credits line replace the pack list', () => {
    const html = renderToStaticMarkup(card(WITH_BUY));
    expect(html).toContain('data-mentor-buy');
    expect(html).not.toContain('data-mentor-packs');
    for (const pick of ['HK$50 · 4,170 credits', 'HK$100 · 8,560 credits', 'HK$200 · 17,350 credits']) expect(html).toContain(pick);
    expect(html).toMatch(/data-buy-amount[^>]*value="50"|value="50"[^>]*data-buy-amount/);
    expect(html).toContain('aria-pressed="true" data-buy-pick="50"');
    expect(html).toContain('≈ 4,170 credits · ≈ 145 questions');
    // One Buy credits button: the box's own.
    expect(html.match(/>Buy credits</g)).toHaveLength(1);
  });

  it('v1.4 in 中文', () => {
    const html = zh(card(WITH_BUY));
    expect(html).toContain('HK$100 · 8,560 點');
    expect(html).toContain('≈ 4,170 點 · ≈ 145 條題目');
    expect(html).toContain('購買點數');
  });

  it('no fee figures: no live line; no studio estimate: credits only', () => {
    const noTerms = renderToStaticMarkup(card({ ...SIGNED_IN, account: { ...SIGNED_IN.account!, buy: { ...BUY, terms: undefined } } }));
    expect(noTerms).not.toContain('≈');
    const noStudio = renderToStaticMarkup(card({ ...SIGNED_IN, account: { ...SIGNED_IN.account!, buy: { ...BUY, studioWorksheet: undefined } } }));
    expect(noStudio).toContain('≈ 4,170 credits<');
  });

  it('an older Mentor (no buy): the pack list and Buy credits as before', () => {
    const html = renderToStaticMarkup(card(SIGNED_IN));
    expect(html).toContain('data-mentor-packs');
    expect(html).not.toContain('data-mentor-buy');
    expect(html.match(/>Buy credits</g)).toHaveLength(1);
  });

  it('formats credits whole, never 0 for a fraction left', () => {
    expect(formatCredits(0.4, 'en')).toBe('<1');
    expect(formatCredits(12345.9, 'en')).toBe('12,345');
    expect(formatCredits(0, 'en')).toBe('0');
  });
});

describe('Settings → AI with the account', () => {
  const noop = () => {};
  const sectionActions = new Proxy({}, { get: () => noop }) as unknown as AiSectionActions;
  const view = (mentor: MentorState, provider: 'mentor' | 'gemini') => {
    const settings = { ...AI_SETTINGS.defaults({ desktop: false }), provider };
    const state = initialAiSetup(settings, { desktop: false }, undefined, () => null);
    return renderToStaticMarkup(
      createElement(AiSectionView, { env: { desktop: false }, state, settings, keys: [], configured: true, listed: null, platform: 'web', actions: sectionActions, mentor, mentorActions: actions, mentorKept: mentor.kind === 'signedIn' ? 'browser' : null }),
    );
  };

  it('signed out: the account card first, the own-key providers as before', () => {
    const html = view({ kind: 'signedOut' }, 'gemini');
    expect(html.indexOf('data-mentor-account')).toBeLessThan(html.indexOf('data-provider="gemini"'));
    expect(html).not.toContain('Your own API key (advanced)');
  });

  it('signed in and in use: own keys move under Advanced, closed', () => {
    const html = view(SIGNED_IN, 'mentor');
    expect(html).toContain('Your own API key (advanced)');
    expect(html).not.toContain('data-provider="gemini"');
  });

  it('signed in with an own key in use: Advanced is open', () => {
    const html = view(SIGNED_IN, 'gemini');
    expect(html).toContain('Your own API key (advanced)');
    expect(html).toContain('data-provider="gemini"');
  });

  it('the web build shows where the sign-in is kept', () => {
    expect(view(SIGNED_IN, 'mentor')).toContain('data-mentor-kept="browser"');
    expect(view({ kind: 'signedOut' }, 'gemini')).toContain('data-mentor-tab-only');
  });

  it('the account is never a provider card or a saved key', () => {
    const html = view(SIGNED_IN, 'gemini');
    expect(html).not.toContain('data-provider="mentor"');
    expect(html).not.toContain('data-key-row="mentor"');
  });
});

describe('credit estimates', () => {
  it('counts 中文 per character and other text by four', () => {
    expect(textTokens('物價水平')).toBe(4);
    expect(textTokens('price level!')).toBe(3);
  });

  it('prices at the account’s rates (credits per million tokens); no rates, no estimate', () => {
    const job = { inputTokens: 1_000_000, outputTokens: 100_000 };
    expect(usdFor(job)).toBeCloseTo(2.25);
    // CONTRACT §2: 100 credits = HK$1, so US$2.25 × 7.8 × 100.
    expect(creditsFor(job, { rates: { inputPerM: 1170, outputPerM: 5850 } })).toBeCloseTo(1755);
    expect(creditsFor(job, {})).toBeNull();
    expect(creditsFor(job, null)).toBeNull();
  });

  it("a studio worksheet lands near Mentor's own estimate (280 credits)", () => {
    const credits = creditsFor(studioJob({ questions: 10, sides: 2, diagrams: 4, images: 1 }), { rates: { inputPerM: 1170, outputPerM: 5850 } }) ?? 0;
    expect(credits).toBeGreaterThan(200);
    expect(credits).toBeLessThan(400);
  });

  it('rounds to "about": whole, two figures from 100, at least 1', () => {
    expect(roundCredits(0.2)).toBe(1);
    expect(roundCredits(12.1)).toBe(13);
    expect(roundCredits(1234)).toBe(1300);
  });

  it('a studio worksheet of 10 MC with diagrams costs about what the proposal measured (US$0.3–0.5)', () => {
    const usd = usdFor(studioJob({ questions: 10, sides: 2, diagrams: 4, images: 1 }));
    expect(usd).toBeGreaterThan(0.3);
    expect(usd).toBeLessThan(0.5);
  });

  it('translate and import check scale with the text', () => {
    expect(usdFor(translateJob(['x'.repeat(8000)], 4))).toBeLessThan(0.05);
    expect(importCheckJob(20, 'y'.repeat(20000)).outputTokens).toBe(7100);
  });

  it('the line: about N · left, and warn words when short', () => {
    const m = resolveMessages(AI_UI_MESSAGES, 'en');
    const ok = renderToStaticMarkup(createElement(CreditEstimateLine, { credits: 40, left: 3456, lang: 'en', m }));
    expect(ok).toContain('Uses about 40 credits · 3,456 left');
    const short = renderToStaticMarkup(createElement(CreditEstimateLine, { credits: 40, left: 10, lang: 'en', m }));
    expect(short).toContain('More than your credits left');
    expect(short).toContain('text-warn-ink');
    const one = renderToStaticMarkup(createElement(CreditEstimateLine, { credits: 1, left: 10, lang: 'en', m }));
    expect(one).toContain('Uses about 1 credit ·');
  });
});

describe("the account's errors and words", () => {
  it('each error offers what to do', () => {
    const kinds = (kind: 'signedOut' | 'noCredits' | 'serviceDown') => errorActions(aiErrorInfo(kind, 'mentor')).map((a) => a.kind);
    expect(kinds('signedOut')).toEqual(['signIn']);
    expect(kinds('noCredits')).toEqual(['buyCredits', 'useOwnKey']);
    expect(kinds('serviceDown')).toEqual(['retry', 'useOwnKey']);
  });

  it('menu lines say "through your account", never "with your key"', () => {
    const m = assistMessages();
    expect(m.sendsTexts(52, 'DSEcon Mentor')).toBe('Sends 52 texts through your DSEcon Mentor account');
    expect(m.sendsTexts(52, 'Google Gemini')).toBe('Sends 52 texts to Google Gemini with your key');
  });
});
