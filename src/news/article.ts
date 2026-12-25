import { decodeEntities } from '@/import/readHtml';

/**
 * A news page → its outlet, date, headline and text (k-1028), after `dse-reels` `reels/news.py`.
 * A small tokenizer rather than `DOMParser`: nothing of the page is ever built, so nothing in it
 * can load or run, and tests need no browser. Text a reader can't see is dropped.
 */

export interface Article {
  outlet: string;
  title: string;
  /** YYYY-MM-DD or ''. */
  date: string;
  text: string;
  /** Why this isn't the whole article: a bot check, a paywall, or no article text found. */
  problem?: 'wall' | 'paywall' | 'noText';
}

/** The page's bytes as text, in the charset it states (many Hong Kong pages were Big5). */
export function decodePage(bytes: Uint8Array, contentType: string): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4000));
  const charset = /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** Outlets by address, where the page's own name is long, odd or missing. */
const OUTLETS: Record<string, string> = {
  'scmp.com': 'South China Morning Post', 'rthk.hk': 'RTHK', 'hk01.com': '香港01', 'mingpao.com': '明報',
  'thestandard.com.hk': 'The Standard', 'hket.com': '香港經濟日報', 'on.cc': '東網', 'hkej.com': '信報',
  'news.gov.hk': '香港政府新聞網', 'info.gov.hk': '香港特區政府新聞公報', 'hongkongfp.com': 'Hong Kong Free Press',
  'inmediahk.net': '獨立媒體', 'bbc.com': 'BBC', 'bbc.co.uk': 'BBC', 'reuters.com': 'Reuters', 'bloomberg.com': 'Bloomberg',
  'ft.com': 'Financial Times', 'nytimes.com': 'The New York Times', 'theguardian.com': 'The Guardian', 'cnbc.com': 'CNBC',
  'apnews.com': 'AP', 'chinadailyhk.com': 'China Daily HK', 'wenweipo.com': '文匯報', 'takungpao.com': '大公報',
  'news.now.com': 'Now 新聞', 'tvb.com': 'TVB', 'i-cable.com': '有線新聞', 'singtao.com': '星島日報', 'stheadline.com': '星島頭條',
  'am730.com.hk': 'am730',
};
/** The Government's own sites publish in both languages: their name on a page in English. */
const OUTLETS_EN: Record<string, string> = { '香港政府新聞網': 'news.gov.hk', '香港特區政府新聞公報': 'HKSAR Government Press Releases' };

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};

function knownOutlet(host: string): string | undefined {
  const names = host.split('.');
  for (let i = 0; i < names.length - 1; i += 1) {
    const name = OUTLETS[names.slice(i).join('.')];
    if (name) return name;
  }
  return undefined;
}

/** The first date written in digits: 2026-12-01, 2026年12月1日, /20261201/, /202612/01/ (the Government's press releases). */
export function dateIn(text: string): string {
  const m = /(20\d\d)[-/.年]\s*(\d{1,2})[-/.月]\s*(\d{1,2})(?!\d)/.exec(text) ?? /(?<!\d)(20\d\d)(\d\d)\/?(\d\d)(?!\d)/.exec(text);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12 || Number(m[3]) < 1 || Number(m[3]) > 31) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

const VOID = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'wbr', 'area', 'base', 'source', 'embed', 'track']);
/** Their content is not markup. */
const RAW = new Set(['script', 'style', 'noscript', 'template', 'textarea', 'title', 'iframe']);
/** Never the article's words. */
const CHROME = new Set(['nav', 'footer', 'aside', 'form', 'header', 'svg', 'button', 'figcaption', 'select', 'dialog']);
const INLINE = new Set(['a', 'abbr', 'b', 'bdi', 'cite', 'code', 'em', 'font', 'i', 'mark', 'q', 's', 'small', 'span', 'strong', 'sub', 'sup', 'time', 'u', 'wbr', 'img']);
const PARAGRAPH = new Set(['p', 'h1', 'h2', 'li']);
/** Closed by the next block, as a browser closes them. */
const SELF_ENDING = new Set(['p', 'li']);
const BODY =
  /fulltext|article[-_]?(body|content|text)|story[-_]?body|(post|entry|rich|detail|main)[-_]?(content|text)|news[-_]?(content|text|detail)|content[-_]?body/i;

interface Line {
  text: string;
  paragraph: boolean;
  /** The article-body elements around it. */
  bodies: number[];
}

interface Page {
  lines: Line[];
  meta: Map<string, string>;
  data: string[];
  title: string;
  times: string[];
}

function attribute(source: string, name: string): string {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(source);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
}

/** Not shown to a reader, so not read here either. */
const hidden = (attrs: string): boolean =>
  /(?:^|\s)hidden(?=[\s=/]|$)/i.test(attrs.replace(/"[^"]*"|'[^']*'/g, '""')) ||
  /^true$/i.test(attribute(attrs, 'aria-hidden')) ||
  /display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?![.\d])/i.test(attribute(attrs, 'style'));

function readPage(html: string): Page {
  const page: Page = { lines: [], meta: new Map(), data: [], title: '', times: [] };
  const open: Array<{ name: string; skip: boolean; body?: number }> = [];
  let bodies = 0;
  let line = '';
  const flush = () => {
    const text = decodeEntities(line).replace(/\s+/g, ' ').trim();
    line = '';
    if (!text || open.some((e) => e.skip)) return;
    page.lines.push({ text, paragraph: open.some((e) => PARAGRAPH.has(e.name)), bodies: open.flatMap((e) => (e.body === undefined ? [] : [e.body])) });
  };
  const tag = /<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi;
  let at = 0;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    line += html.slice(at, m.index);
    at = tag.lastIndex;
    const name = m[2]?.toLowerCase();
    if (!name) continue;
    if (!INLINE.has(name)) flush();
    if (m[1]) {
      const from = open.map((e) => e.name).lastIndexOf(name);
      if (from >= 0) {
        if (INLINE.has(name) && open[from].skip) flush();
        open.length = from;
      }
      continue;
    }
    const attrs = m[3];
    if (name === 'meta') {
      const key = (attribute(attrs, 'property') || attribute(attrs, 'name') || attribute(attrs, 'itemprop')).toLowerCase();
      const content = attribute(attrs, 'content');
      if (key && content && !page.meta.has(key)) page.meta.set(key, content);
    }
    if (name === 'time') page.times.push(attribute(attrs, 'datetime'));
    if (VOID.has(name)) continue;
    if (RAW.has(name)) {
      const close = new RegExp(`</${name}`, 'gi');
      close.lastIndex = at;
      const end = close.exec(html)?.index ?? html.length;
      const content = html.slice(at, end);
      if (name === 'title' && !page.title) page.title = decodeEntities(content).replace(/\s+/g, ' ').trim();
      if (name === 'script' && /ld\+json/i.test(attribute(attrs, 'type'))) page.data.push(content);
      at = end;
      tag.lastIndex = end;
      continue;
    }
    if (!INLINE.has(name) && SELF_ENDING.has(open.at(-1)?.name ?? '') && (name === open.at(-1)?.name || open.at(-1)?.name === 'p')) open.pop();
    const skip = CHROME.has(name) || hidden(attrs);
    // The words before a hidden inline element are the line's; its own are not.
    if (skip) flush();
    const isBody = name === 'article' || (/^(div|section|main|td)$/.test(name) && BODY.test(`${attribute(attrs, 'class')} ${attribute(attrs, 'id')} ${attribute(attrs, 'itemprop')}`));
    open.push({ name, skip, ...(isBody ? { body: (bodies += 1) } : {}) });
  }
  line += html.slice(at);
  flush();
  return page;
}

type Data = Record<string, unknown>;

/** The page's schema.org articles. */
function dataArticles(blobs: readonly string[]): Data[] {
  const out: Data[] = [];
  const walk = (value: unknown, depth: number) => {
    if (depth > 6 || typeof value !== 'object' || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((v) => walk(v, depth + 1));
      return;
    }
    const o = value as Data;
    if ([o['@type']].flat().some((t) => typeof t === 'string' && t.endsWith('Article'))) out.push(o);
    for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage']) walk(o[key], depth + 1);
  };
  for (const blob of blobs) {
    try {
      walk(JSON.parse(blob.trim()), 0);
    } catch {
      // Broken data: the page's words are still there.
    }
  }
  return out;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const WALL = /just a moment|attention required|verify you are (a )?human|are you a robot|captcha|access denied|enable javascript and cookies|request blocked|請啟用 ?javascript/i;
const PAYWALL = /subscribe to (read|continue)|subscribers only|to continue reading|premium content|sign in to read|訂戶專享|訂閱以閱讀|登入以繼續|成為會員|付費內容|只供訂戶|請訂閱/i;
const CJK = /[㐀-鿿]/g;
/** An article's shortest: 200 letters, or 80 when a third of it is Chinese. */
const tooShort = (text: string): boolean => text.length < ((text.match(CJK)?.length ?? 0) > text.length / 3 ? 80 : 200);

/** "<headline> - RTHK": the outlet's name off the end. */
function withoutOutlet(title: string, outlet: string, host: string): string {
  const m = /^(.+?)\s*(?:[|｜]| [-–] )\s*([^|｜]{1,40})$/.exec(title);
  if (!m) return title;
  const tail = m[2].trim().toLowerCase();
  const name = outlet.toLowerCase();
  return tail && (name.includes(tail) || tail.includes(name) || host.includes(tail)) ? m[1].trim() : title;
}

export function readArticle(html: string, url: string): Article {
  const page = readPage(html);
  const host = hostOf(url);
  const body = (a: Data) => str(a.articleBody);
  const data = dataArticles(page.data).sort((a, b) => body(b).length - body(a).length)[0] ?? {};
  const publisher = [data.publisher].flat()[0] as Data | undefined;
  const heading = decodeEntities(str(data.headline)) || page.meta.get('og:title') || page.title;
  const known = knownOutlet(host);
  const outlet = ((known && !/[㐀-鿿]/.test(heading) && OUTLETS_EN[known]) || known || page.meta.get('og:site_name') || str(publisher?.name) || host).trim();
  const date =
    [str(data.datePublished), ...['article:published_time', 'datepublished', 'pubdate', 'publishdate', 'date'].map((k) => page.meta.get(k) ?? ''), ...page.times, url]
      .map(dateIn)
      .find(Boolean) ?? '';

  const join = (lines: readonly Line[], least: number) => [...new Set(lines.map((l) => l.text).filter((t) => t.length >= least))].join('\n');
  const paragraphs = join(page.lines.filter((l) => l.paragraph), 8);
  const byBody = new Map<number, Line[]>();
  for (const l of page.lines)
    for (const id of l.bodies) {
      const lines = byBody.get(id);
      if (lines) lines.push(l);
      else byBody.set(id, [l]);
    }
  const container = [...byBody.values()].map((lines) => join(lines, 2)).reduce((a, b) => (b.length > a.length ? b : a), '');
  // The article's own element without the page's lists of links, unless it holds only a teaser.
  const words = container.length >= paragraphs.length * 0.6 ? container : paragraphs;
  const stated = decodeEntities(body(data).replace(/<[^>]+>/g, ' ')).replace(/[^\S\n]+/g, ' ').trim();
  const text = stated.length >= Math.max(200, words.length / 2) ? stated : words;

  const seen = `${page.title} ${paragraphs.slice(0, 3000)} ${words.slice(0, 3000)}`;
  const locked = /^(false|no|0)$/i.test(String(data.isAccessibleForFree ?? ''));
  const problem =
    text.length < 400 && WALL.test(seen) ? 'wall'
    : (locked && text.length < 1500) || (text.length < 600 && PAYWALL.test(seen)) ? 'paywall'
    : tooShort(text) ? 'noText'
    : undefined;
  return { outlet, title: withoutOutlet(heading.replace(/\s+/g, ' ').trim(), outlet, host), date, text, ...(problem ? { problem } : {}) };
}
