/**
 * The provider layer's contract. `src/ai/` imports nothing from React, the store,
 * `src/model`, `src/settings`, `@/platform` or Tauri: it is plain transport.
 */

export const PROVIDER_IDS = ['gemini', 'deepseek', 'qwen', 'openrouter', 'openai', 'anthropic', 'custom', 'ollama', 'mentor'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];
export type ApiFamily = 'gemini' | 'openai' | 'anthropic';
export type OutputDialect =
  | 'gemini-jsonSchema' | 'gemini-responseFormat' | 'gemini-mime'
  | 'openai-jsonSchema' | 'openai-jsonObject' | 'anthropic-jsonSchema' | 'prompt';
export type JsonSchema = Readonly<Record<string, unknown>>;

export interface ProviderPreset {
  id: ProviderId;
  /** "Google Gemini". */
  label: string;
  /** 'hosted': the DSEcon Mentor account (k-0519), never a card among the own-key providers. */
  group: 'top' | 'more' | 'hosted';
  /** Gemini only. */
  recommended?: true;
  hk: { status: 'available' | 'notOfficial' | 'unavailable' | 'local' | 'unknown'; note: string };
  /** One line under the name. */
  blurb: string;
  /** Verified facts only; the Translate privacy line and Settings "What is sent". */
  privacy: string;
  family: ApiFamily;
  /** '' for custom. */
  baseUrl: string;
  /** Qwen regions. A `template` URL holds `{WorkspaceId}`, filled from the Workspace field. */
  baseUrlChoices?: ReadonlyArray<{ label: string; url: string; template?: boolean }>;
  baseUrlEditable: boolean;
  /** false: ollama. */
  keyRequired: boolean;
  /** https only; opened with platform openExternal. */
  keyUrl?: string;
  /** https only; where a billing error sends the teacher to add credit. Absent = `keyUrl`. */
  billingUrl?: string;
  /** A few words beside the key-page link (Gemini: turn on a VPN first). */
  keyHint?: string;
  /** Key-shape check. */
  keyPrefix?: RegExp;
  /** [0] = default. */
  models: ReadonlyArray<{ id: string; label: string; note?: string; extra?: Record<string, unknown> }>;
  structured: 'gemini' | 'json_schema' | 'json_object' | 'anthropic';
  maxTokensParam?: 'max_tokens' | 'max_completion_tokens';
  outputCap: number;
  /** `extraBody` turns the model's thinking off, so replies need no room for it (`thinkingRoom`). */
  thinkingOff?: true;
  extraBody?: Record<string, unknown>;
  extraHeaders?: Record<string, string>;
  concurrency: number;
  /** Append "(not X)" deny hints to glossary pins (an A/B switch for the eval). */
  denyHintsInPrompt: boolean;
  /** Offered on 429. */
  quotaFallbackModel?: string;
  /**
   * 'mentor': Gemini's request, wrapped for DSEcon Mentor's relay (`src/ai/adapters/mentor.ts`,
   * the k-0518 notes (outside the repo)); the secret is the sign-in token, sent as a bearer (k-0519).
   */
  relay?: 'mentor';
}
export interface ProviderConfig {
  provider: ProviderId;
  apiKey: string | null;
  model: string;
  baseUrl: string;
  /**
   * Own Gemini key only (u-zso2, `lightJobs.ts`): the model the easy jobs (`LIGHT_FEATURES`) run
   * on, when the teacher turned it on. Absent = every job on `model`. Ignored by every other provider.
   */
  lightModel?: string;
  /**
   * The hosted relay only (k-0806, CONTRACT v1.10 §3b): `/ai/credits` said `grounding.status: "on"`
   * for this account. Only then does a request's `grounding` reach Mentor and `ground` exist;
   * absent, the client drops `grounding` and every request is exactly as before. Mentor decides
   * who may (SUPER_ADMIN, desktop app); the editor only follows its answer.
   */
  grounding?: true;
}
export interface ChatTurn { role: 'user' | 'assistant'; content: string }
/** A picture sent with a request: `data:image/png|jpeg|webp|gif;base64,…`. Never a remote URL. */
export interface ImagePart { dataUrl: string }
export interface CompletionRequest {
  system: string;
  /** Few-shot pair(s), then the real payload last. */
  turns: ChatTurn[];
  /** ITEMS_SCHEMA, or a caller's own flat schema with its `shapeHint`. */
  schema: JsonSchema;
  /** Appended to `system` on a rung that doesn't enforce `schema`; absent = the items shape. */
  shapeHint?: string;
  maxOutputTokens: number;
  signal: AbortSignal;
  /**
   * Pictures sent with the last user turn (k-0514), in order. A provider that cannot read
   * pictures (`supportsImages`) never gets them: the client drops them, so a caller that
   * wants to tell the model "a figure is attached" must ask `supportsImages(preset)` first.
   */
  images?: readonly ImagePart[];
  /** Give up after this long in all. Absent: 120 s; a streamed request 90 s of silence or 10 minutes (k-1039); the hosted relay 330 s. */
  timeoutMs?: number;
  /** Which feature asked; sent to the hosted relay for its usage record only (k-0519). */
  feature?: AiFeature;
  /**
   * The hosted relay's `Idempotency-Key` (k-0521 F10): one per logical request, the same on
   * every transport retry, so Mentor never charges a repeat (it answers `409 duplicate_request`). The client makes one when absent
   * (and a new one for each different body it sends); a caller that asks again for the same
   * thing after a timeout passes the key it used before.
   */
  requestKey?: string;
  /**
   * Notes grounding (k-0806, CONTRACT v1.10 §3b): what Mentor searches its own teaching notes
   * with; the passages are added on Mentor and never come back. Sent only when the client's
   * config allows it (`ProviderConfig.grounding`), else dropped. Set by `groundedClient`.
   */
  grounding?: GroundingAsk;
}
/** `grounding` on `/ai/generate`: the teacher's request and the question text; up to 4 syllabus key-point codes. */
export interface GroundingAsk {
  query: string;
  keyPoints?: readonly string[];
}
/** How Mentor's receipt says grounding went: `used` = passages were added; every other status ran without notes. */
export type GroundingStatus = 'used' | 'none' | 'off' | 'desktop_only' | 'rate_limited' | 'unavailable';
/** The receipt's `grounding`, counts only (there is never note text in it). */
export interface GroundingReceipt {
  status: GroundingStatus;
  passages: number;
}
/** One question for `/ai/ground`: a request-local key and its plain text. */
export interface GroundItem {
  key: string;
  text: string;
}
/** `/ai/ground`'s labels for one item (CONTRACT v1.10 §3b). Codes are shape-checked only: callers check them against the syllabus. */
export interface GroundLabels {
  key: string;
  /** The closest key points, best first; `notRequired` = EDB's "NOT required" limits for each. */
  keyPoints: Array<{ code: string; score: number; notRequired: string[] }>;
  /** The topics of the nearest past-paper MCQs, by name exactly as the bank lists them. */
  mcqTopics: Array<{ topic: string; votes: number; score: number }>;
  /** Whether Mentor's notes cover it. */
  notes?: { covered: boolean; topic?: string; score?: number };
}
export interface GroundRequest {
  items: readonly GroundItem[];
  /** Which job asked, for the usage log only (it isn't sent). */
  feature: AiFeature;
  signal: AbortSignal;
}
/** The relay's `feature` (CONTRACT §3): recorded with the usage, never sent to Google. */
export type AiFeature =
  | 'translate' | 'importCheck' | 'studio' | 'studio.pick' | 'studio.read' | 'studio.write' | 'studio.solve' | 'studio.quality' | 'studio.diagram'
  | 'answers' | 'quality' | 'polish' | 'coverage' | 'tag' | 'generate' | 'assist' | 'test' | 'diagram.answer' | 'diagram.recreate' | 'rewrite' | 'other';
export interface CompletionResult {
  text: string;
  finish: 'stop' | 'length' | 'safety' | 'other';
  dialect: OutputDialect;
  model: string;
  ms: number;
  /**
   * Token counts as the provider reported them (k-0537). `input` is the whole prompt, cached part
   * included; `cached` is the part the provider read from its prompt cache (billed at its discount);
   * `cacheWrite` is Anthropic's cache-creation count (billed at a premium); `thinking` sits inside
   * the output bill. Each provider names these differently; the adapters translate.
   */
  usage?: TokenUsage;
  /** The hosted relay only: credits left after this call, from Mentor's receipt (k-0524). */
  balance?: number;
  /** The hosted relay only: credits Mentor's receipt says this call cost (k-0537). */
  charged?: number;
  /** The hosted relay only: the receipt's `grounding` (k-0806), when the request carried `grounding`. */
  grounding?: GroundingReceipt;
}
export interface TokenUsage { input?: number; output?: number; thinking?: number; cached?: number; cacheWrite?: number }
export type AiErrorKind =
  | 'notConfigured' | 'region' | 'badKey' | 'keyBlocked' | 'networkOrKey' | 'network'
  | 'quota' | 'billing' | 'model' | 'policy' | 'badRequest' | 'server'
  | 'timeout' | 'cancelled' | 'safety' | 'truncated' | 'badOutput'
  /** The hosted relay (k-0519): sign in again · not enough credits · the month's limit · paused or off. */
  | 'signedOut' | 'noCredits' | 'monthlyCap' | 'serviceDown';
export type AiAction =
  | 'retry' | 'openSettings' | 'chooseModel' | 'switchProvider' | 'openKeyPage' | 'openBilling' | 'useFallbackModel'
  | 'signIn' | 'buyCredits' | 'useOwnKey';
export interface AiErrorInfo {
  kind: AiErrorKind;
  provider: ProviderId;
  status?: number;
  retryAfterMs?: number;
  /** Teacher-facing, already mapped. */
  message: string;
  /** Provider text, key-redacted, ≤ 300 chars, shown as text. */
  detail?: string;
  /** Stops a run: region, badKey, keyBlocked, quota, billing, model, policy, notConfigured. */
  fatal: boolean;
  actions: AiAction[];
  /** Part of the reply had arrived when it broke off (k-1132): it may be charged, so only the teacher asks again. */
  cutOff?: true;
}
export class AiError extends Error {
  constructor(readonly info: AiErrorInfo) {
    super(info.message);
    this.name = 'AiError';
  }
}
export const isAiError = (x: unknown): x is AiError => x instanceof AiError;
export interface ModelInfo { id: string; label?: string }
export interface HttpDeps { fetch: typeof fetch; now: () => number; sleep: (ms: number, signal: AbortSignal) => Promise<void> }
export interface AiClient {
  /** Throws AiError. Runs the structured-output ladder and transport retries. */
  complete(req: CompletionRequest): Promise<CompletionResult>;
  /**
   * `complete`, streamed (k-0514): `onText` gets the whole reply so far each time more arrives.
   * Same result, same errors, same output-dialect ladder. Absent on a client that cannot
   * stream (tests' fakes): callers use `complete`. A failure before the first text is an
   * ordinary `AiError`; after it, the error is thrown too and the caller keeps what it had.
   */
  stream?(req: CompletionRequest, onText: (reply: string) => void): Promise<CompletionResult>;
  /** [] on failure. */
  listModels(signal: AbortSignal): Promise<ModelInfo[]>;
  /**
   * Typed questions answered by TypeSafe Jev through DSEcon Mentor's `/ai/decide` (k-0567,
   * CONTRACT v1.7 §3a). Present only on the hosted relay's client. Resolves to null when this
   * Mentor doesn't offer it for `feature` (an older Mentor, or switched off): send the job
   * through `complete` as before. Throws AiError like `complete` (credits, sign-in, network).
   */
  decide?(req: DecideRequest): Promise<DecideResult | null>;
  /**
   * Mentor's `/ai/ground` (k-0806, CONTRACT v1.10 §3b): syllabus key points, past-paper MCQ
   * topics and notes coverage per item, labels only. Present only on the hosted relay's client
   * when the account may (`ProviderConfig.grounding`). Never throws: null for any refusal or
   * failure (404, 403 `desktop_only`, a limit, the network, a cancel), and the caller goes on
   * exactly as without it. At most `GROUND_MAX_ITEMS` items a call.
   */
  ground?(req: GroundRequest): Promise<GroundLabels[] | null>;
}
/** One typed question (docs.typesafe.ai/primitives): pick one option of `criteria`, or yes/no. */
export interface DecideQuestion {
  type: 'choice' | 'noul';
  instructions: unknown;
  /** choice: option name → its description (2–255). noul: optional `{ true, false }`. */
  criteria?: unknown;
}
export interface DecideRequest {
  feature: AiFeature;
  state: unknown;
  questions: Record<string, DecideQuestion>;
  signal: AbortSignal;
  /** The relay's `Idempotency-Key`, as for `complete`. */
  requestKey?: string;
  /** Give up after this long (default 60 s, room for Mentor's Gemini fallback); the studio read waits less. */
  timeoutMs?: number;
}
export type DecideAnswer =
  | { type: 'choice'; choice: string; confidence: number | null; probabilities: Record<string, number> }
  | { type: 'noul'; noul: number };
export interface DecideResult {
  /** By question name; a question with no usable answer is absent. */
  answers: Record<string, DecideAnswer>;
  /** `jev-1.14.0`, or the Gemini model that answered after Jev failed. */
  model: string;
  /** Jev failed and Mentor's Gemini light model answered (rough probabilities, confidence null). */
  fallback: boolean;
  ms: number;
  usage?: TokenUsage;
  charged?: number;
  balance?: number;
}
export type ConnectionTest =
  | { ok: true; ms: number; model: string; sample: string; followedGlossary: boolean }
  | { ok: false; error: AiErrorInfo };
