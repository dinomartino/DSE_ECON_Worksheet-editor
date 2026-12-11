/**
 * The only file of Encrypted cloud that touches the network (k-0857; `src/test/networkCalls.test.ts`
 * allows it on purpose, PLAN § 3.4 point 7). Two kinds of request leave through it, and nothing else:
 * - Mentor's vault routes (`${MENTOR.api}/vault/…`, `api.ts`): ids, sizes, sealed records, MACs;
 * - the presigned R2 URLs those routes hand out: a PUT of an already sealed object, a GET of one.
 * Paper text never reaches this file: `source.ts` seals it in the core first.
 * No cookies (`credentials: 'omit'`), no redirects (a token or presigned URL never follows one).
 */

export interface NetRequest {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers: Record<string, string>;
  body?: string | Uint8Array<ArrayBuffer>;
  signal?: AbortSignal;
}

export interface NetResponse {
  status: number;
  header(name: string): string | null;
  text(): Promise<string>;
  bytes(): Promise<Uint8Array<ArrayBuffer>>;
}

export type NetFetch = (url: string, request: NetRequest) => Promise<NetResponse>;

/** Request headers a browser sets itself and refuses from script; the presigned grant may list them. */
const FORBIDDEN = new Set(['content-length', 'host', 'connection']);

export const browserFetch: NetFetch = async (url, request) => {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.headers)) {
    if (!FORBIDDEN.has(name.toLowerCase())) headers[name] = value;
  }
  const res = await fetch(url, {
    method: request.method,
    headers,
    body: request.body,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: request.signal,
  });
  return {
    status: res.status,
    header: (name) => res.headers.get(name),
    text: () => res.text(),
    bytes: async () => new Uint8Array(await res.arrayBuffer()),
  };
};
