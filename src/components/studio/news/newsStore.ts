import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { spentClient } from '@/ai/spent';
import type { AiClient, AiErrorInfo, ProviderPreset } from '@/ai/types';
import type { LanguageMode } from '@/model/types';
import { dateIn, decodePage, readArticle, type Article } from '@/news/article';
import { readNews } from '@/news/read';
import { screenshotText } from '@/news/screenshot';
import { MAX_CONCEPTS, MAX_SOURCES, type BiDraft, type NewsConcept, type NewsFact, type NewsReading, type NewsSource } from '@/news/types';
import { LinkError, type LinkFail, type LinkPage } from '@/platform/newsLink';
import type { OcrResult } from '@/platform/ocr';
import { sidesFor } from '@/generate/recipe';

/**
 * The studio's DRQ from news tab (k-1028, step 1): sources → "What happened", which the teacher
 * corrects. In memory only: an article's text is never kept, so there is nothing to save or reopen.
 */

export interface NewsEnv {
  resolve(): Promise<{ ok: true; deps: { client: AiClient; preset: ProviderPreset } } | { ok: false; error: AiErrorInfo }>;
  /** Rejects with `LinkError`. */
  readLink(url: string): Promise<LinkPage>;
  /** Reads a PNG or JPEG offline; undefined when this build has no text recognition. */
  readPicture(bytes: Uint8Array): Promise<OcrResult | undefined>;
}

/** Why a source could not be read; the way on is always pasting. */
export type SourceProblem = LinkFail | NonNullable<Article['problem']> | 'noOcr' | 'badPicture' | 'noWords';

export interface NewsState {
  sources: NewsSource[];
  /** Sources whose words need a close look: a hard-to-read screenshot. */
  unsure: string[];
  language: LanguageMode;
  busy?: 'link' | 'picture' | 'read';
  problem?: SourceProblem;
  reading?: NewsReading;
  /** A source changed since the reading. */
  stale: boolean;
  spent: number;
  error?: AiErrorInfo;
  /** True when the page was read into a source. */
  addLink(url: string): Promise<boolean>;
  addText(kind: 'text' | 'table'): void;
  addPicture(picture: Blob): Promise<void>;
  editSource(id: string, patch: Partial<Pick<NewsSource, 'outlet' | 'date' | 'title' | 'text'>>): void;
  removeSource(id: string): void;
  setLanguage(language: LanguageMode): void;
  read(): Promise<void>;
  stop(): void;
  editSummary(patch: Partial<BiDraft>): void;
  editFact(id: string, patch: Partial<Pick<NewsFact, 'text' | 'clear'>>): void;
  removeFact(id: string): void;
  editConcept(at: number, patch: Partial<Pick<NewsConcept, 'code' | 'why'>>): void;
  addConcept(code: string): void;
  removeConcept(at: number): void;
  dismissError(): void;
  clear(): void;
}

/** "scmp.com/…" as a teacher pastes it. */
const withScheme = (url: string): string => (/^[a-z][a-z\d+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`);

export function createNewsStore(env: NewsEnv, language: () => LanguageMode = () => 'en'): UseBoundStore<StoreApi<NewsState>> {
  let abort: AbortController | undefined;
  let last = 0;
  return create<NewsState>((set, get) => {
    const room = () => !get().busy && get().sources.length < MAX_SOURCES;
    const add = (source: Omit<NewsSource, 'id'>): string => {
      last += 1;
      const id = `S${last}`;
      set((s) => ({ sources: [...s.sources, { id, ...source }], stale: s.reading !== undefined, problem: undefined }));
      return id;
    };
    const editReading = (fn: (r: NewsReading) => NewsReading) => set((s) => (s.reading ? { reading: fn(s.reading) } : {}));
    /** One job at a time; `job` gets a signal that Stop and Clear end, and must not touch the state after it. */
    const run = async (busy: NonNullable<NewsState['busy']>, job: (signal: AbortSignal) => Promise<void>) => {
      const mine = new AbortController();
      abort = mine;
      set({ busy, problem: undefined, error: undefined });
      try {
        await job(mine.signal);
      } finally {
        if (abort === mine) {
          abort = undefined;
          set({ busy: undefined });
        }
      }
    };

    return {
      sources: [],
      unsure: [],
      language: language(),
      stale: false,
      spent: 0,

      async addLink(url) {
        if (!room() || !url.trim()) return false;
        let read = false;
        await run('link', async (signal) => {
          try {
            const page = await env.readLink(withScheme(url));
            if (signal.aborted) return;
            const { problem, ...article } = readArticle(decodePage(page.bytes, page.contentType), page.finalUrl);
            if (problem) {
              set({ problem });
              return;
            }
            add({ kind: 'link', url: page.finalUrl, ...article });
            read = true;
          } catch (thrown) {
            if (!signal.aborted) set({ problem: thrown instanceof LinkError ? thrown.kind : 'unreachable' });
          }
        });
        return read;
      },

      addText(kind) {
        if (room()) add({ kind, outlet: '', date: '', title: '', url: '', text: '' });
      },

      async addPicture(picture) {
        if (!room()) return;
        if (!/^image\/(png|jpeg)$/.test(picture.type)) {
          set({ problem: 'badPicture' });
          return;
        }
        await run('picture', async (signal) => {
          try {
            const result = await env.readPicture(new Uint8Array(await picture.arrayBuffer()));
            if (signal.aborted) return;
            if (!result) {
              set({ problem: 'noOcr' });
              return;
            }
            const { text, unsure } = screenshotText(result);
            if (!text) {
              set({ problem: 'noWords' });
              return;
            }
            const id = add({ kind: 'screenshot', outlet: '', date: dateIn(text), title: '', url: '', text });
            if (unsure) set((s) => ({ unsure: [...s.unsure, id] }));
          } catch {
            if (!signal.aborted) set({ problem: 'badPicture' });
          }
        });
      },

      editSource(id, patch) {
        if (get().busy === 'read') return;
        set((s) => ({ sources: s.sources.map((x) => (x.id === id ? { ...x, ...patch } : x)), stale: s.reading !== undefined }));
      },
      removeSource(id) {
        if (get().busy === 'read') return;
        set((s) => ({ sources: s.sources.filter((x) => x.id !== id), stale: s.reading !== undefined }));
      },
      setLanguage(language) {
        if (get().busy !== 'read') set((s) => ({ language, stale: s.stale || (s.reading !== undefined && language !== s.language) }));
      },

      async read() {
        const sources = get().sources.filter((s) => s.text.trim());
        if (get().busy || sources.length === 0) return;
        await run('read', async (signal) => {
          const resolved = await env.resolve();
          if (signal.aborted) return;
          if (!resolved.ok) {
            set({ error: resolved.error });
            return;
          }
          const client = spentClient(resolved.deps.client, (credits) => set((s) => ({ spent: s.spent + credits })));
          const out = await readNews(sources, sidesFor(get().language), { client, preset: resolved.deps.preset }, signal);
          if (signal.aborted) return;
          if (out.ok) set({ reading: out.reading, stale: false });
          else if (out.error.kind !== 'cancelled') set({ error: out.error });
        });
      },
      stop() {
        abort?.abort();
        abort = undefined;
        set({ busy: undefined });
      },

      editSummary: (patch) => editReading((r) => ({ ...r, summary: { ...r.summary, ...patch } })),
      editFact: (id, patch) => editReading((r) => ({ ...r, facts: r.facts.map((f) => (f.id === id ? { ...f, ...patch } : f)) })),
      removeFact: (id) => editReading((r) => ({ ...r, facts: r.facts.filter((f) => f.id !== id) })),
      editConcept: (at, patch) =>
        editReading((r) => ({
          ...r,
          // The teacher's own key point: the AI's fit was about another one.
          concepts: r.concepts.map((c, i) => (i !== at ? c : patch.code && patch.code !== c.code ? { why: c.why, ...patch, code: patch.code } : { ...c, ...patch })),
        })),
      addConcept: (code) => editReading((r) => (r.concepts.length >= MAX_CONCEPTS || r.concepts.some((c) => c.code === code) ? r : { ...r, concepts: [...r.concepts, { code, why: { en: '', zh: '' } }] })),
      removeConcept: (at) => editReading((r) => ({ ...r, concepts: r.concepts.filter((_, i) => i !== at) })),
      dismissError: () => set({ error: undefined }),
      clear() {
        get().stop();
        set({ sources: [], unsure: [], language: language(), problem: undefined, reading: undefined, stale: false, spent: 0, error: undefined });
      },
    };
  });
}
