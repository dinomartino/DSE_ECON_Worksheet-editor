import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { presetFor } from '@/ai/providers';
import type { AiClient, CompletionRequest } from '@/ai/types';
import { buildPayload, MAX_EDIT_NOTE_CHARS } from '@/diagramGen/prompt';
import { UiLanguageOverride } from '@/i18n/language';
import { INVENTED, REQUEST, solver, studioDraft, writeReply } from '@/questionStudio/fixtures';
import { EMPTY_CORPUS } from '@/questionStudio/nearCopy';
import type { StudioEnv } from '@/questionStudio/session';
import { MAX_NOTE_CHARS, type StudioDeps } from '@/questionStudio/types';
import { scriptedClient } from '@/translate/testKit';
import { localChatStorage } from './chatStorage';
import { createChatStore } from './chatStore';
import type { Chat } from './chatTypes';
import { Composer } from './Composer';
import { liveEngine } from './engine';

/** k-0813 (u-5bx3): a long brief typed or pasted into the studio chat reaches the AI whole. */

const preset = presetFor('gemini');

/** A pasted brief of exactly `n` characters: English and 中文, line breaks, quotes, a table row. */
function brief(n: number): string {
  const unit = 'Scenario: the government of Country A sets a price ceiling on rice at $8 per kg. 「政府對白米實施價格上限。」 "Quote" | Q | P |\n';
  return unit.repeat(Math.ceil(n / unit.length)).slice(0, n).replace(/\s+$/, '').padEnd(n, '。');
}

/** Every string anywhere in a request's JSON payloads. */
function stringsOf(req: CompletionRequest): string[] {
  const out: string[] = [];
  const walk = (x: unknown) => {
    if (typeof x === 'string') out.push(x);
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') Object.values(x).forEach(walk);
  };
  for (const turn of req.turns) {
    const parts = typeof turn.content === 'string' ? [turn.content] : (turn.content as Array<{ text?: string }>).flatMap((p) => (p.text ? [p.text] : []));
    for (const text of parts) {
      try {
        walk(JSON.parse(text));
      } catch {
        out.push(text);
      }
    }
  }
  return out;
}

const pickReply = JSON.stringify({ picks: [{ code: 'C.ped', reason: 'elasticity' }] });

describe('a long brief in the studio chat (k-0813)', () => {
  it('3,000 characters sent from the chat reach the pick and the write requests intact', async () => {
    const text = brief(3000);
    expect(text).toHaveLength(3000);
    const client = scriptedClient([pickReply, writeReply([INVENTED[0]]), solver()]);
    const env: StudioEnv = {
      resolve: async () => ({ ok: true, deps: { client, preset, glossary: null, corpus: EMPTY_CORPUS }, compared: { past: 10, mine: 0 } }),
      references: async () => [],
    };
    const store = new Map<string, string>();
    const useChat = createChatStore({
      env,
      engine: liveEngine,
      storage: localChatStorage({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) }),
      language: () => 'en',
      initialSettings: { count: 1 },
    });
    await useChat.getState().send(text);

    const chat = useChat.getState().chats.find((c) => c.id === useChat.getState().activeId) as Chat;
    expect(chat.turns[0]).toMatchObject({ role: 'user', text });
    expect(client.requests.length).toBeGreaterThanOrEqual(2);
    const [pick, write] = client.requests;
    expect(stringsOf(pick)).toContain(text);
    expect(stringsOf(write)).toContain(text);
    expect(chat.drafts).toHaveLength(1);
  });

  it('a long change to a draft reaches the rewrite request intact', async () => {
    const text = brief(3000);
    const client = scriptedClient([writeReply([INVENTED[0]]), solver()]);
    const deps: StudioDeps = { client: client as AiClient, preset, glossary: null, corpus: EMPTY_CORPUS, random: () => 0.3 };
    const out = await liveEngine.refine({ ...REQUEST, count: 1 }, studioDraft('d1'), { kind: 'change', text }, [], deps, { signal: new AbortController().signal });
    expect(out.ok).toBe(true);
    expect(stringsOf(client.requests[0])).toContain(text);
  });

  it('a long diagram edit note is kept whole, at the same limit as the chat', () => {
    expect(MAX_EDIT_NOTE_CHARS).toBe(MAX_NOTE_CHARS);
    const note = brief(3000);
    const payload = buildPayload({ sides: ['en'], question: 'Q', key: 'A', edit: { spec: {} as never, note } } as never, false);
    expect(payload.edit?.note).toBe(note);
  });
});

function composer(text: string, lang: 'en' | 'zh-HK' = 'en') {
  const chat: Chat = {
    v: 1,
    id: 'c1',
    createdAt: '2026-12-10T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
    refs: [],
    turns: [],
    drafts: [],
    picks: [],
    settings: { count: 3, level: 'same', language: 'en' },
    lastText: '',
  };
  const noop = () => {};
  return renderToStaticMarkup(
    <UiLanguageOverride.Provider value={lang}>
      <Composer chat={chat} running={false} text={text} onText={noop} onClearDraft={noop} onSend={noop} onStop={noop} onAddReference={noop} onRemoveReference={noop} onSettings={noop} suggestions={[]} />
    </UiLanguageOverride.Provider>,
  );
}

describe('the chat box takes a long brief (k-0813)', () => {
  it('no 600-character cap: the box stops only at the engine’s limit, and says nothing before it', () => {
    const html = composer(brief(3000));
    expect(html).toContain(`maxLength="${MAX_NOTE_CHARS}"`);
    expect(html).not.toContain('data-chat-limit');
  });

  it('at the limit it says so, in English and 中文', () => {
    const full = brief(MAX_NOTE_CHARS);
    expect(composer(full)).toMatch(/data-chat-limit[^>]*>This message has reached the 20,000-character limit/);
    expect(composer(full, 'zh-HK')).toContain('這則訊息已達 20,000 字的上限');
  });
});
