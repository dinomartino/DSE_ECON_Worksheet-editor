import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { spentClient } from '@/ai/spent';
import type { AiClient, AiErrorInfo, ProviderPreset } from '@/ai/types';
import type { LanguageMode } from '@/model/types';
import { factProblems, isTextless } from '@/news/check';
import { dateIn, decodePage, readArticle, type Article } from '@/news/article';
import { readNews } from '@/news/read';
import { screenshotText } from '@/news/screenshot';
import { MAX_CONCEPTS, MAX_SOURCES, type BiDraft, type NewsConcept, type NewsFact, type NewsReading, type NewsSource } from '@/news/types';
import { LinkError, type LinkFail, type LinkPage } from '@/platform/newsLink';
import type { OcrResult } from '@/platform/ocr';
import { sidesFor } from '@/generate/recipe';
import type { Glossary } from '@/glossary/types';
import { keepReading } from '@/news/kept';
import { newId } from '@/model/factories';
import { omit } from '@/model/omit';
import { forSaving } from '../chat/chatStorage';
import type { Chat } from '../chat/chatTypes';
import { MAX_TOPICS, topicDrqs, type DrqTopic, type TopicProblem, type TopicStorage } from '../topics/topicStorage';
import type { TopicChat } from '../topics/topicChat';

/**
 * The studio's DRQ from news tab (k-1028, step 1): sources → "What happened", which the teacher
 * corrects. An article is in memory only. "What happened" is a saved topic from its first reading on
 * (k-1078, `topics/topicStorage.ts`), in our own words (`news/kept.ts`), and can be opened again.
 */

export interface NewsEnv {
  resolve(): Promise<{ ok: true; deps: { client: AiClient; preset: ProviderPreset } } | { ok: false; error: AiErrorInfo }>;
  /** Rejects with `LinkError`. */
  readLink(url: string): Promise<LinkPage>;
  /** Reads a PNG or JPEG offline; undefined when this build has no text recognition. */
  readPicture(bytes: Uint8Array): Promise<OcrResult | undefined>;
  /** Absent: nothing is saved. */
  topics?: TopicStorage;
  /** The DRQ of the topic on screen (k-1078 step 4); absent: DRQs are written in a paper only. */
  chat?: TopicChat;
  /** The terms any text may share with an article: without them a saved line may look copied. */
  glossary?(): Promise<Glossary | null>;
}

/** A save waits this long for the next keystroke. */
const SAVE_MS = 400;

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
  /** The saved topics, newest first. */
  topics: DrqTopic[];
  /** The topic on screen, once it is saved. */
  topicId?: string;
  /** The teacher's own name for it. */
  name?: string;
  /** Lines of this topic left out of the save: they still hold an article's words. */
  copied: number;
  saveProblem?: { problem: TopicProblem; seen?: true };
  /** There is no room for another topic: the teacher chooses which one goes. */
  askDelete: boolean;
  /** What the tab shows: "What happened", or its DRQ. */
  view: 'read' | 'drq';
  /** The DRQ is being planned, written or changed: the topic stays on screen until it is done. */
  writing: boolean;
  setView(view: NewsState['view']): void;
  /** Whether this topic can be saved; false asks the teacher to delete one. Asked before anything is spent. */
  hasRoom(): boolean;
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
  /** Empties the tab. What is saved stays. */
  clear(): void;
  /** Reads the saved topics again (another window may have changed them). */
  refreshTopics(): void;
  /** False when what is on screen could not be saved, so it stays. */
  openTopic(id: string): boolean;
  newTopic(): boolean;
  /** A blank name goes back to the summary's words. */
  renameTopic(id: string, name: string): void;
  /** Returns its Undo; undefined when it could not be deleted. */
  deleteTopic(id: string): (() => void) | undefined;
  doneAsking(): void;
  dismissSaveProblem(): void;
  /** Saves now what waits for the next keystroke. */
  flush(): void;
}

/** "scmp.com/…" as a teacher pastes it. */
const withScheme = (url: string): string => (/^[a-z][a-z\d+.-]*:/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`);

export function createNewsStore(env: NewsEnv, language: () => LanguageMode = () => 'en'): UseBoundStore<StoreApi<NewsState>> {
  let abort: AbortController | undefined;
  let last = 0;
  let glossary: Glossary | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Something on screen isn't saved. */
  let dirty = false;
  let created: string | undefined;
  /** Opening a topic is not a change to it. */
  let quiet = false;
  const store = create<NewsState>((set, get) => {
    const room = () => !get().busy && get().sources.length < MAX_SOURCES;
    const add = (source: Omit<NewsSource, 'id'>): string => {
      last += 1;
      const id = `S${last}`;
      set((s) => ({ sources: [...s.sources, { id, ...source }], stale: s.reading !== undefined, problem: undefined }));
      return id;
    };
    const loadGlossary = async () => {
      glossary ??= (await env.glossary?.().catch(() => null)) ?? null;
    };
    const save = () => {
      clearTimeout(timer);
      timer = undefined;
      const { reading, sources, language, name, topicId } = get();
      const chat = env.chat?.get();
      if (!env.topics || !dirty || (!reading && !chat)) return;
      const kept = reading && keepReading(reading, sources, glossary);
      const now = new Date().toISOString();
      const id = topicId ?? newId();
      created ??= now;
      const problem = env.topics.put({ v: 1, id, ...(name ? { name } : {}), createdAt: created, updatedAt: now, language, sources: kept?.sources ?? [], ...(kept ? { reading: kept.reading } : {}), ...(chat ? { chat: forSaving(chat) } : {}) });
      dirty = problem !== undefined;
      set((s) => ({
        topicId: problem ? topicId : id,
        copied: kept?.copied ?? 0,
        topics: env.topics!.load(),
        askDelete: s.askDelete || problem === 'limit',
        saveProblem: problem && (s.saveProblem?.problem === problem ? s.saveProblem : { problem }),
      }));
    };
    const blank = (): Partial<NewsState> => ({ sources: [], unsure: [], language: language(), problem: undefined, reading: undefined, stale: false, spent: 0, error: undefined, topicId: undefined, name: undefined, copied: 0, saveProblem: undefined, view: 'read' });
    /** Another topic's DRQ on screen, or none: not a change to it. */
    const show = (state: Partial<NewsState>, chat: Chat | undefined) => {
      quiet = true;
      env.chat?.open(chat);
      set(state);
      quiet = false;
    };
    const locked = () => get().busy !== undefined || get().writing;
    const leave = () => {
      clearTimeout(timer);
      timer = undefined;
      dirty = false;
      created = undefined;
      last = 0;
    };
    const full = () => (env.topics?.load().length ?? 0) >= MAX_TOPICS;
    /** The reopened source a page is the text of: same outlet and day, and it states every figure seen in it before. */
    const refillOf = (article: Pick<NewsSource, 'outlet' | 'date' | 'title' | 'text'>): NewsSource | undefined =>
      get().sources.find(
        (s) =>
          isTextless(s) &&
          s.outlet.trim() !== '' &&
          s.outlet === article.outlet &&
          s.date === article.date &&
          (get().reading?.facts ?? []).every((f) => {
            if (f.source !== s.id) return true;
            const missing = factProblems(f, [{ ...s, ...article }]).untraced;
            return missing.every((n) => !f.known?.includes(n));
          }),
      );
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
      topics: [],
      copied: 0,
      askDelete: false,
      view: 'read',
      writing: false,

      setView: (view) => set({ view }),
      hasRoom() {
        if (get().topicId || !full()) return true;
        set({ topics: env.topics!.load(), askDelete: true });
        return false;
      },

      async addLink(url) {
        // A reopened source can take its text back when there is no room for another.
        if (get().busy || !url.trim() || (!room() && !get().sources.some(isTextless))) return false;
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
            const again = refillOf(article);
            if (again) set((s) => ({ sources: s.sources.map((x) => (x.id === again.id ? { ...x, ...article, url: page.finalUrl } : x)) }));
            else if (get().sources.length < MAX_SOURCES) add({ kind: 'link', url: page.finalUrl, ...article });
            else return;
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
        set((s) => {
          // Its own text back in a reopened source is no change to it.
          const refill = Object.keys(patch).every((k) => k === 'text') && s.sources.some((x) => x.id === id && x.kept);
          return { sources: s.sources.map((x) => (x.id === id ? { ...x, ...patch } : x)), stale: s.stale || (!refill && s.reading !== undefined) };
        });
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
        // A source with no text here would lose its facts.
        if (get().busy || sources.length === 0 || get().sources.some(isTextless)) return;
        // Said before anything is spent.
        if (!get().hasRoom()) return;
        await run('read', async (signal) => {
          const resolved = await env.resolve();
          if (signal.aborted) return;
          if (!resolved.ok) {
            set({ error: resolved.error });
            return;
          }
          const client = spentClient(resolved.deps.client, (credits) => set((s) => ({ spent: s.spent + credits })));
          const [out] = await Promise.all([readNews(sources, sidesFor(get().language), { client, preset: resolved.deps.preset }, signal), loadGlossary()]);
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
        leave();
        show(blank(), undefined);
      },

      refreshTopics: () => set({ topics: env.topics?.load() ?? [] }),
      openTopic(id) {
        if (id === get().topicId) return true;
        if (locked()) return false;
        save();
        if (dirty) return false;
        const topics = env.topics?.load() ?? [];
        const topic = topics.find((t) => t.id === id);
        // Another window deleted it.
        if (!topic) {
          set({ topics });
          return false;
        }
        void loadGlossary();
        leave();
        created = topic.createdAt;
        last = Math.max(0, ...topic.sources.map((s) => Number(s.id.slice(1)) || 0));
        show({ ...blank(), topics, topicId: id, name: topic.name, language: topic.language, sources: topic.sources, reading: topic.reading, view: topicDrqs(topic).length > 0 || !topic.reading ? 'drq' : 'read' }, topic.chat);
        return true;
      },
      newTopic() {
        if (locked()) return false;
        save();
        if (dirty) return false;
        get().clear();
        set({ topics: env.topics?.load() ?? [], askDelete: full() });
        return true;
      },
      renameTopic(id, words) {
        save();
        const topic = env.topics?.load().find((t) => t.id === id);
        if (!env.topics || !topic) return get().refreshTopics();
        const name = words.trim() || undefined;
        const problem = env.topics.put({ ...omit(topic, 'name'), ...(name ? { name } : {}) });
        set({ topics: env.topics.load(), ...(problem ? { saveProblem: { problem } } : id === get().topicId ? { name } : {}) });
      },
      deleteTopic(id) {
        const shown = id === get().topicId;
        if (!env.topics || (shown && locked())) return undefined;
        const { topics } = env;
        if (shown) save();
        const topic = topics.load().find((t) => t.id === id);
        const problem = topics.remove(id);
        if (problem) {
          set({ saveProblem: { problem } });
          return undefined;
        }
        // The articles go back too when the one on screen is put back.
        const { sources, unsure, reading, stale, spent, language, name, copied, view } = get();
        const chat = shown ? env.chat?.get() : undefined;
        if (shown) get().clear();
        // Something else may have been waiting for the room.
        save();
        set({ topics: topics.load(), askDelete: get().askDelete && full() });
        return () => {
          if (!topic) return;
          const back = topics.put(topic);
          const empty = !locked() && !get().reading && get().sources.length === 0 && !env.chat?.get();
          if (!back && shown && empty) {
            created = topic.createdAt;
            last = Math.max(0, ...sources.map((s) => Number(s.id.slice(1)) || 0));
            show({ sources, unsure, reading, stale, spent, language, name, copied, view, topicId: id }, chat);
          }
          set({ topics: topics.load(), ...(back ? { saveProblem: { problem: back } } : {}) });
        };
      },
      doneAsking: () => set({ askDelete: false }),
      dismissSaveProblem: () => set((s) => ({ saveProblem: s.saveProblem && { ...s.saveProblem, seen: true } })),
      flush: save,
    };
  });
  const changed = () => {
    dirty = true;
    clearTimeout(timer);
    if (env.topics) timer = setTimeout(() => store.getState().flush(), SAVE_MS);
  };
  store.subscribe((s, was) => {
    if (quiet || !s.reading || (s.reading === was.reading && s.sources === was.sources && s.language === was.language)) return;
    changed();
  });
  let chat = env.chat?.get();
  env.chat?.subscribe(() => {
    const now = env.chat!.get();
    const writing = env.chat!.running();
    if (writing !== store.getState().writing) store.setState({ writing });
    if (now === chat) return;
    chat = now;
    if (now && !quiet) changed();
  });
  return store;
}
