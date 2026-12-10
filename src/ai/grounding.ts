import type { AiClient, AiFeature, CompletionRequest, GroundItem, GroundLabels, GroundingAsk, GroundingReceipt, GroundingStatus } from './types';

/**
 * Notes grounding (k-0806, CONTRACT v1.10 §3b; plan k-0803): Mentor's own teaching notes and
 * syllabus data, used on Mentor. The editor sends a search query (`grounding` on
 * `/ai/generate`) or plain question texts (`/ai/ground`) and gets back counts and labels only:
 * note text never reaches it, so there is none to show or log. Mentor decides who may
 * (SUPER_ADMIN, desktop app); the client offers it only when `/ai/credits` said so
 * (`ProviderConfig.grounding`). When it doesn't, or Mentor refuses, every action behaves as
 * it did before grounding existed. Plain transport like the rest of `src/ai/`.
 */

/** `/ai/ground` takes 1–40 items a call. */
export const GROUND_MAX_ITEMS = 40;
/** `grounding.query` and an item's `text`: at most 4,000 characters. */
export const GROUND_MAX_CHARS = 4000;
/** `grounding.keyPoints`: at most 4 codes. */
export const GROUND_MAX_KEY_POINTS = 4;
/** `/ai/ground`'s body is at most 256 KB: a share of this many characters per item keeps 40 Chinese texts (3 bytes a character) under it. */
const GROUND_BODY_CHARS = 80_000;
/** An item key Mentor accepts. */
const GROUND_KEY = /^[A-Za-z0-9._:()-]{1,80}$/;

const STATUSES: ReadonlySet<string> = new Set<GroundingStatus>(['used', 'none', 'off', 'desktop_only', 'rate_limited', 'unavailable']);

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);

/** Text cut to `max` characters without splitting a surrogate pair. */
function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** The `grounding` field as Mentor accepts it, or null when there is nothing to search with. */
export function groundingField(ask: GroundingAsk | undefined): { query: string; keyPoints?: string[] } | null {
  if (!ask) return null;
  const query = clip(ask.query.replace(/\s+/g, ' ').trim(), GROUND_MAX_CHARS);
  if (!query) return null;
  const keyPoints = [...new Set((ask.keyPoints ?? []).filter((c): c is string => typeof c === 'string' && c.length > 0 && c.length <= 40))].slice(0, GROUND_MAX_KEY_POINTS);
  return keyPoints.length ? { query, keyPoints } : { query };
}

/** The receipt's `grounding` (`mentor.grounding`, or the SSE `event: mentor`'s), or undefined. */
export function readGroundingReceipt(x: unknown): GroundingReceipt | undefined {
  if (!isRecord(x) || typeof x.status !== 'string' || !STATUSES.has(x.status)) return undefined;
  const passages = num(x.passages);
  return { status: x.status as GroundingStatus, passages: passages !== undefined && passages > 0 ? Math.floor(passages) : 0 };
}

/** How many note passages a reply was written with: 0 unless the receipt says `used`. */
export const passagesOf = (receipt: GroundingReceipt | undefined): number => (receipt?.status === 'used' ? receipt.passages : 0);

/** `/ai/ground`'s body: valid unique keys, texts trimmed and cut to fit, empty ones left out; null when nothing is left. */
export function groundBody(items: readonly GroundItem[]): { items: GroundItem[] } | null {
  const seen = new Set<string>();
  const kept: GroundItem[] = [];
  for (const item of items) {
    if (!GROUND_KEY.test(item.key) || seen.has(item.key)) continue;
    const text = item.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    seen.add(item.key);
    kept.push({ key: item.key, text });
    if (kept.length >= GROUND_MAX_ITEMS) break;
  }
  if (!kept.length) return null;
  const share = Math.min(GROUND_MAX_CHARS, Math.floor(GROUND_BODY_CHARS / kept.length));
  return { items: kept.map((item) => ({ key: item.key, text: clip(item.text, share) })) };
}

/** `/ai/ground`'s 200 body, checked; only keys that were sent. Null when it isn't the shape. */
export function readGround(body: unknown, sent: ReadonlySet<string>): GroundLabels[] | null {
  if (!isRecord(body) || !Array.isArray(body.items)) return null;
  const out: GroundLabels[] = [];
  for (const raw of body.items) {
    if (!isRecord(raw) || typeof raw.key !== 'string' || !sent.has(raw.key) || out.some((o) => o.key === raw.key)) continue;
    const keyPoints = (Array.isArray(raw.keyPoints) ? raw.keyPoints : []).flatMap((k) => {
      if (!isRecord(k) || typeof k.code !== 'string' || !k.code || k.code.length > 40) return [];
      const notRequired = (Array.isArray(k.notRequired) ? k.notRequired : []).filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length <= 300).slice(0, 10);
      return [{ code: k.code, score: num(k.score) ?? 0, notRequired }];
    });
    const mcqTopics = (Array.isArray(raw.mcqTopics) ? raw.mcqTopics : []).flatMap((t) =>
      isRecord(t) && typeof t.topic === 'string' && t.topic && t.topic.length <= 200 ? [{ topic: t.topic, votes: num(t.votes) ?? 0, score: num(t.score) ?? 0 }] : [],
    );
    const labels: GroundLabels = { key: raw.key, keyPoints: keyPoints.slice(0, 5), mcqTopics: mcqTopics.slice(0, 8) };
    if (isRecord(raw.notes) && typeof raw.notes.covered === 'boolean') {
      const topic = typeof raw.notes.topic === 'string' && raw.notes.topic.length <= 200 ? raw.notes.topic : undefined;
      const score = num(raw.notes.score);
      labels.notes = { covered: raw.notes.covered, ...(topic ? { topic } : {}), ...(score !== undefined ? { score } : {}) };
    }
    out.push(labels);
  }
  return out;
}

/**
 * Labels for any number of items, `GROUND_MAX_ITEMS` a call, one call at a time, by key. Empty
 * when the client can't ground or the first call is refused (the rest would be too); a later
 * call that fails leaves its items out. Never throws.
 */
export async function groundAll(client: Pick<AiClient, 'ground'>, items: readonly GroundItem[], feature: AiFeature, signal: AbortSignal, size = GROUND_MAX_ITEMS): Promise<Map<string, GroundLabels>> {
  const out = new Map<string, GroundLabels>();
  if (!client.ground || items.length === 0) return out;
  for (let i = 0; i < items.length; i += size) {
    if (signal.aborted) break;
    const labels = await client.ground({ items: items.slice(i, i + size), feature, signal });
    if (!labels) {
      if (i === 0) break;
      continue;
    }
    for (const l of labels) out.set(l.key, l);
  }
  return out;
}

/**
 * The same client, with `grounding` added to every `complete` and `stream` request it sends
 * (or, given `only`, to those of these features), and each receipt's grounding handed to `seen`. With no `ask` (nothing to search with) it is
 * the client itself. The client drops `grounding` when the account may not use it.
 */
export function groundedClient(client: AiClient, ask: GroundingAsk | null | undefined, seen: (receipt: GroundingReceipt) => void, only?: readonly AiFeature[]): AiClient {
  if (!ask || !groundingField(ask)) return client;
  const note = <T extends { grounding?: GroundingReceipt }>(res: T): T => {
    if (res.grounding) seen(res.grounding);
    return res;
  };
  // `only`: just these features' requests carry it (the studio grounds its writing, not its solves or diagrams, k-0819).
  const wants = (req: CompletionRequest) => !only || (req.feature !== undefined && only.includes(req.feature));
  return {
    ...client,
    complete: async (req) => (wants(req) ? note(await client.complete({ ...req, grounding: ask })) : client.complete(req)),
    ...(client.stream ? { stream: async (req, onText) => (wants(req) ? note(await client.stream!({ ...req, grounding: ask }, onText)) : client.stream!(req, onText)) } : {}),
  };
}

/** Keeps a job's receipts: how many passages its last reply (the one it kept) was written with. */
export function groundingTally(): { seen: (receipt: GroundingReceipt) => void; passages: () => number } {
  let last = 0;
  return {
    seen: (receipt) => {
      last = passagesOf(receipt);
    },
    passages: () => last,
  };
}
