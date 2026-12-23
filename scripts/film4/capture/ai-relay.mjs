// k-1060 (from film 3's): where a capture's AI answers come from. capture/common.mjs asks this module for every
// Mentor call the page makes (the page itself only ever talks to `https://dseconmentor.com`, which the harness
// answers in the browser's route; nothing leaves the machine except what is described here):
//
//   stand-in   (default) the job's own made-up answers, on a frame count (stage 2). No credit is spent.
//   live       the page's `/ai/generate` call goes ONCE to the DEV Mentor on this machine (`localhost` only) with
//              the dev token, which is read here from /root/.config/hosted-ai-dev/env and goes nowhere else: not
//              to the page, not to a log, not to a fixture. The real answer goes back to the page. Every paid call
//              is appended to the ledger (so a failed take still counts) and the answers are kept for replay.
//   replay     the answers of an earlier live take (capture/fixtures/<job id>.json) in call order: free, and the
//              same words every take.
//
// Guards of the live mode: a local server only (the host is checked), `--max-calls` per take (default 4),
// `--max-credits` per take (default 60), `--budget` over the whole ledger (default 150: the brief's cap), no `--twice` (replay for
// the second take), and no live take of a job whose fixture is already in the repo unless `--again` is given.
//
// What the film must not show is removed from what the page gets (and from the fixture): the relay's model name
// (a third-party name) becomes `mentor-film`, the provider's response id and model version are dropped, the real
// request id becomes `req_<n>`. The AI's words are never changed.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
export const LEDGER = process.env.FILM_LEDGER ?? '/home/workspace/Outbox/k-1060/credits-ledger.jsonl';
const devEnvPath = () => process.env.FILM_DEV_ENV ?? '/root/.config/hosted-ai-dev/env'; // FILM_DEV_ENV: only for a self-test against a fake local server
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The dev Mentor: a local server and a token. The token is returned to this module's closures only. */
function devMentor() {
  const env = Object.fromEntries(
    fs.readFileSync(devEnvPath(), 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()]),
  );
  const origin = new URL(env.MENTOR_BASE_URL);
  if (!['localhost', '127.0.0.1'].includes(origin.hostname)) throw new Error(`live mode refuses: MENTOR_BASE_URL host is ${origin.hostname}, not a local dev server`);
  if (!env.MENTOR_TOKEN) throw new Error('live mode: the dev env file has no MENTOR_TOKEN');
  const token = env.MENTOR_TOKEN;
  return {
    /** True when `text` holds the token (or anything shaped like one): such a file must not be kept. */
    holdsSecret: (text) => text.includes(token) || /dsm_[A-Za-z0-9]{12,}/.test(text),
    async call(method, p, { headers = {}, body, timeoutMs }) {
      const res = await fetch(`${origin.origin}/api/app/v1${p}`, {
        method,
        headers: { authorization: `Bearer ${token}`, ...headers },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
      return { status: res.status, contentType: res.headers.get('content-type') ?? 'application/json', text: await res.text() };
    },
  };
}

/** A reply with what names the provider or the request taken out (the film shows no third-party model name). */
function cleanReply(text, contentType, n, model) {
  const neutral = (s) => s.replace(/gemini-(?:4-)?(?:hydrogen|helium)/gi, model).replace(/gemini (?:4 )?(?:hydrogen|helium)/gi, 'default model');
  const gemini = (o) => {
    if (o && typeof o === 'object') {
      delete o.modelVersion;
      delete o.responseId;
    }
    return o;
  };
  const receipt = {};
  const mentor = (m) => ({ ...m, requestId: `req_${n + 1}`, model });
  if (/text\/event-stream/.test(contentType)) {
    const blocks = text.split(/\r?\n\r?\n/).filter(Boolean).map((block) => {
      const lines = block.split(/\r?\n/);
      const event = lines.find((l) => l.startsWith('event:'))?.slice(6).trim() ?? 'message';
      const dataLine = lines.find((l) => l.startsWith('data:'));
      if (!dataLine) return block;
      let o;
      try { o = JSON.parse(dataLine.slice(5).trim()); } catch { return neutral(block); }
      if (event === 'mentor') {
        Object.assign(receipt, o);
        o = mentor(o);
      } else {
        gemini(o?.response ?? o);
      }
      return lines.map((l) => (l === dataLine ? `data: ${JSON.stringify(o)}` : l)).join('\n');
    });
    return { text: `${neutral(blocks.join('\n\n'))}\n\n`, receipt };
  }
  let o;
  try { o = JSON.parse(text); } catch { return { text: neutral(text), receipt }; }
  if (o && typeof o === 'object' && o.mentor) {
    Object.assign(receipt, o.mentor);
    o.mentor = mentor(o.mentor);
  }
  gemini(o?.response);
  return { text: neutral(JSON.stringify(o)), receipt };
}

/** What the page's credits chip reads: the stand-in's own shape, with the dev account's real numbers. */
function pageCredits(real, { model, mentorHost }) {
  return {
    status: real.status ?? 'on',
    balance: real.balance,
    model,
    rates: real.rates,
    estimates: real.estimates,
    extraPct: real.extraPct,
    buyUrl: `https://${mentorHost}/account#ai-credits`,
    pricingUrl: `https://${mentorHost}/pricing#ai-credits`,
  };
}

const r3 = (n) => Math.round(n * 1e3) / 1e3;

/** Everything the ledger has charged so far (every live take of every job). */
function ledgerCharged() {
  if (!fs.existsSync(LEDGER)) return 0;
  return fs.readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).reduce((sum, line) => {
    try {
      const e = JSON.parse(line);
      return sum + (e.type === 'call' && Number.isFinite(e.charged) ? e.charged : 0);
    } catch { return sum; }
  }, 0);
}
function ledgerAdd(entry) {
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
  fs.appendFileSync(LEDGER, `${JSON.stringify({ ts: new Date().toISOString(), ...entry })}\n`);
}

/**
 * One take's AI. opts: { mode, jobId, take, model, mentorHost, fixturePath, startBalance (replay), maxCalls, maxCredits, budget, again }
 * Methods: credits(balanceNow) -> the payload for GET /ai/credits; generate({ raw, headers, n, body }) -> { status,
 * contentType, text, charged, balance } | { error }; finish() -> summary; fixture() -> what a live take saved.
 */
export async function makeAi(opts) {
  const { mode, jobId, take, model, mentorHost } = opts;
  const state = { mode, calls: [], errors: [], spent: 0, firstCredits: null };
  const api = { mode, state };
  if (mode === 'stand-in') {
    api.finish = async () => ({ mode });
    return api;
  }

  if (mode === 'replay') {
    const file = opts.fixturePath ?? path.join(FIXTURES, `${jobId}.json`);
    if (!fs.existsSync(file)) throw new Error(`replay: no fixture at ${file} (record one with --ai=live first)`);
    const fixture = JSON.parse(fs.readFileSync(file, 'utf8'));
    // `--show-balance=N` (opts.startBalance): the balance the chip reads when the take starts. The fixture's balances are
    // shifted by the difference (the charges are not), so takes recorded out of order on one account still read as one run
    // in the film. The answers are untouched.
    const startBalance = Number.isFinite(opts.startBalance) ? opts.startBalance : fixture.credits.balance;
    const shift = r3(startBalance - fixture.credits.balance);
    const shifted = (text) => {
      if (!shift) return text;
      try {
        const o = JSON.parse(text);
        if (o?.mentor && Number.isFinite(o.mentor.balance)) o.mentor.balance = r3(o.mentor.balance + shift);
        return JSON.stringify(o);
      } catch { return text; }
    };
    api.fixture = fixture;
    api.startBalance = startBalance;
    api.features = fixture.calls.map((c) => c.feature);
    api.credits = async (balanceNow) => ({ ...pageCredits(fixture.credits, { model, mentorHost }), balance: balanceNow });
    api.generate = async ({ n, body }) => {
      const c = fixture.calls[n];
      if (!c) return { error: `replay: the page made call ${n + 1} (${body.feature}) but the fixture has ${fixture.calls.length}` };
      if (c.feature !== body.feature || c.stream !== Boolean(body.stream)) return { error: `replay: call ${n + 1} is ${body.feature} (stream ${Boolean(body.stream)}) but the fixture recorded ${c.feature} (stream ${c.stream})` };
      state.calls.push({ feature: c.feature, stream: c.stream, status: c.status, charged: c.charged, balance: r3(c.balance + shift) });
      return { status: c.status, contentType: c.contentType, text: shifted(c.body), charged: c.charged, balance: r3(c.balance + shift) };
    };
    api.finish = async () => {
      if (state.calls.length !== fixture.calls.length) state.errors.push(`replay: the page made ${state.calls.length} calls, the fixture has ${fixture.calls.length}`);
      return { mode, fixture: path.relative(process.cwd(), file), calls: state.calls, charged: 0, balanceShift: shift, errors: state.errors };
    };
    api.failed = () => state.errors.length;
    return api;
  }

  if (mode !== 'live') throw new Error(`--ai=${mode}: stand-in, live or replay`);
  const maxCalls = opts.maxCalls ?? 4;
  const maxCredits = opts.maxCredits ?? 60;
  const budget = opts.budget ?? 150;
  const fixturePath = path.join(FIXTURES, `${jobId}.json`);
  if (fs.existsSync(fixturePath) && !opts.again) throw new Error(`live: ${path.relative(process.cwd(), fixturePath)} already exists; replay it (--ai=replay) or pass --again to pay for a new take`);
  const dev = devMentor();
  const before = JSON.parse((await dev.call('GET', '/ai/credits', { timeoutMs: 20_000 })).text);
  if (before.status && before.status !== 'on') throw new Error(`live: the dev Mentor's AI is ${before.status}`);
  api.startBalance = before.balance;
  state.before = before.balance;
  state.firstCredits = pageCredits(before, { model, mentorHost });
  api.credits = async () => {
    const res = await dev.call('GET', '/ai/credits', { timeoutMs: 20_000 });
    return pageCredits(JSON.parse(res.text), { model, mentorHost });
  };
  api.generate = async ({ raw, headers, n, body }) => {
    if (state.calls.length >= maxCalls) return { error: `live: refused call ${n + 1} (${body.feature}): --max-calls=${maxCalls}` };
    if (state.spent >= maxCredits) return { error: `live: refused call ${n + 1} (${body.feature}): ${state.spent.toFixed(2)} credits spent this take, --max-credits=${maxCredits}` };
    const sofar = ledgerCharged();
    if (sofar + state.spent >= budget) return { error: `live: refused call ${n + 1} (${body.feature}): the ledger has ${sofar.toFixed(2)} credits, --budget=${budget}` };
    const t0 = Date.now();
    let res;
    try {
      res = await dev.call('POST', '/ai/generate', {
        // The page's own request key comes from its seeded random numbers (the same in every take): Mentor would take a
        // second take's call for a repeat of the first. A live call carries a fresh key of its own.
        headers: { 'content-type': 'application/json', ...(headers['idempotency-key'] ? { 'idempotency-key': crypto.randomUUID() } : {}) },
        body: raw,
        timeoutMs: 240_000,
      });
    } catch (e) {
      ledgerAdd({ type: 'call', job: jobId, take, n: n + 1, feature: body.feature, error: String(e?.name ?? e), charged: 0 });
      return { error: `live: call ${n + 1} (${body.feature}) failed: ${String(e?.name ?? e)}` };
    }
    const latencyMs = Date.now() - t0;
    const cleaned = cleanReply(res.text, res.contentType, n, model);
    const charged = Number(cleaned.receipt.charged);
    const balance = Number(cleaned.receipt.balance);
    const paid = Number.isFinite(charged) ? charged : 0;
    state.spent += paid;
    const entry = { feature: body.feature, stream: Boolean(body.stream), status: res.status, contentType: res.contentType, charged: paid, balance: Number.isFinite(balance) ? balance : null, latencyMs, body: cleaned.text };
    state.calls.push(entry);
    ledgerAdd({ type: 'call', job: jobId, take, n: n + 1, feature: body.feature, stream: entry.stream, status: res.status, charged: paid, balance: entry.balance, latencyMs });
    if (res.status < 200 || res.status >= 300) state.errors.push(`live: call ${n + 1} (${body.feature}) answered ${res.status}: ${res.text.slice(0, 160)}`);
    return { status: res.status, contentType: res.contentType, text: cleaned.text, charged: paid, balance: entry.balance };
  };
  api.failed = () => state.errors.length;
  api.holdsSecret = dev.holdsSecret;
  api.finish = async () => {
    let after = null;
    try { after = JSON.parse((await dev.call('GET', '/ai/credits', { timeoutMs: 20_000 })).text).balance; } catch { /* the summary says null */ }
    const calls = state.calls.map((c) => ({ feature: c.feature, stream: c.stream, status: c.status, charged: c.charged, balance: c.balance, latencyMs: c.latencyMs }));
    const summary = { mode, calls, charged: Math.round(state.spent * 1000) / 1000, balanceBefore: state.before, balanceAfter: after, errors: state.errors };
    summary.delta = Number.isFinite(after) ? Math.round((state.before - after) * 1000) / 1000 : null;
    ledgerAdd({ type: 'take', job: jobId, take, charged: summary.charged, balanceBefore: summary.balanceBefore, balanceAfter: summary.balanceAfter, delta: summary.delta, calls: state.calls.length });
    return summary;
  };
  /** What a live take keeps for replay: the answers, in order, and the first credits payload. Nothing else. */
  api.fixture = () => ({
    id: jobId,
    about: 'k-1060: the answers of a live take against the dev Mentor (made-up question, no account data); replayed by capture/ai-relay.mjs',
    recorded: new Date().toISOString().slice(0, 10),
    credits: state.firstCredits,
    calls: state.calls,
  });
  return api;
}

/** Waits (real time) until `test()` is true; false when the limit passes. */
export async function pollUntil(test, limitMs, stepMs = 25) {
  for (let t = 0; t < limitMs; t += stepMs) {
    if (await test()) return true;
    await sleep(stepMs);
  }
  return Boolean(await test());
}
