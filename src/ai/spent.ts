import type { AiClient } from './types';

/**
 * What a reply actually cost (k-0876 step 4, DESIGN.md § 4 "AI credits row": each reply's footer
 * shows what it actually cost, from the receipts). The client as it was, with each call's
 * charge from DSEcon Mentor's receipt (`charged` on a completion or a Jev read) handed to `add`
 * as it comes back. An own key has no receipts, so nothing is added: its cost is the provider's.
 *
 * Optional members stay optional: a client with no `stream` or `decide` gets none (the reader
 * asks Jev only where `decide` is there).
 */
export function spentClient(client: AiClient, add: (credits: number) => void): AiClient {
  const note = (charged: number | undefined) => {
    if (typeof charged !== 'number' || !Number.isFinite(charged) || charged <= 0) return;
    try {
      add(charged);
    } catch {
      // A record that cannot be kept never takes the run down.
    }
  };
  const stream = client.stream;
  const decide = client.decide;
  return {
    ...client,
    complete: async (req) => {
      const res = await client.complete(req);
      note(res.charged);
      return res;
    },
    ...(stream
      ? {
          stream: async (req, onText) => {
            const res = await stream.call(client, req, onText);
            note(res.charged);
            return res;
          },
        }
      : {}),
    ...(decide
      ? {
          decide: async (req) => {
            const res = await decide.call(client, req);
            note(res?.charged);
            return res;
          },
        }
      : {}),
  };
}

/** Credits as the footer says them: one decimal under 10, whole numbers above ("0.4", "7.2", "38"). */
export function spentRounded(credits: number): number {
  return credits < 10 ? Math.max(0.1, Math.round(credits * 10) / 10) : Math.round(credits);
}
