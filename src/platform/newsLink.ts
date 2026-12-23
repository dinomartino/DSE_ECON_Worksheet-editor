/**
 * Reads one news page the teacher named, from their own computer (`src-tauri/src/news_link.rs`,
 * which holds the guards; k-1028). Desktop only: a browser may not read another site's page.
 *
 *   news_read_link({ url }) → { finalUrl, contentType, body (base64) }, or "<kind>: <detail>"
 */
import { isDesktop } from './index';

export const LINK_FAILS = ['badLink', 'notPublic', 'notFound', 'refused', 'missing', 'redirects', 'notPage', 'tooBig', 'timeout', 'unreachable'] as const;
export type LinkFail = (typeof LINK_FAILS)[number];

export class LinkError extends Error {
  constructor(readonly kind: LinkFail) {
    super(kind);
    this.name = 'LinkError';
  }
}

export interface LinkPage {
  finalUrl: string;
  contentType: string;
  bytes: Uint8Array;
}

/** The shell's error string as a `LinkError`. */
export function linkError(cause: unknown): LinkError {
  const kind = String(cause instanceof Error ? cause.message : cause).split(':')[0];
  return new LinkError(LINK_FAILS.find((k) => k === kind) ?? 'unreachable');
}

type Fake = Record<string, { html?: string; finalUrl?: string; fail?: LinkFail }>;

// Dev builds only (as `ocr.ts`): browser checks outside the shell set `window.__ECON_FAKE_LINKS__`.
function devFake(): Fake | undefined {
  if (process.env.NODE_ENV !== 'development' || typeof window === 'undefined') return undefined;
  return (window as unknown as { __ECON_FAKE_LINKS__?: Fake }).__ECON_FAKE_LINKS__;
}

export const canReadLinks = (): boolean => isDesktop() || devFake() !== undefined;

/** Rejects with `LinkError`. Asks once; a refusal is for the teacher to get round by pasting. */
export async function readLink(url: string): Promise<LinkPage> {
  const fake = devFake();
  if (fake) {
    const page = fake[url];
    if (!page || page.fail) throw new LinkError(page?.fail ?? 'notFound');
    return { finalUrl: page.finalUrl ?? url, contentType: 'text/html; charset=utf-8', bytes: new TextEncoder().encode(page.html ?? '') };
  }
  if (!isDesktop()) throw new LinkError('unreachable');
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    const page = await invoke<{ finalUrl: string; contentType: string; body: string }>('news_read_link', { url });
    return { finalUrl: page.finalUrl, contentType: page.contentType, bytes: Uint8Array.from(atob(page.body), (c) => c.charCodeAt(0)) };
  } catch (cause) {
    throw linkError(cause);
  }
}
