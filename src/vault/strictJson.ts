/**
 * Strict JSON for the index (docs/design/encrypted-cloud.md § 8.2): UTF-8 without a byte-order mark;
 * no duplicate key in any object at any depth; numbers only as non-negative integer tokens (no `.`,
 * exponent, `-`, leading zero, NaN, Infinity) below 2^53; no lone surrogate escapes. `JSON.parse`
 * can't see duplicate keys or `2.0` against `2`, so this is a small parser of its own.
 * Anything else throws `VaultError('index_bad')`.
 */
import { fail } from './errors';

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
/** Objects have a null prototype, so a key named `__proto__` is an ordinary own key. */
export interface JsonObject {
  [key: string]: JsonValue;
}

const MAX_DEPTH = 64;

export function parseStrictJson(bytes: Uint8Array): JsonValue {
  let text: string;
  try {
    // ignoreBOM keeps a leading U+FEFF in the text, where the grammar then refuses it.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return fail('index_bad', 'not UTF-8');
  }
  return new Parser(text).parseDocument();
}

class Parser {
  private i = 0;

  constructor(private readonly s: string) {}

  parseDocument(): JsonValue {
    this.skipWs();
    const v = this.value(0);
    this.skipWs();
    if (this.i !== this.s.length) this.bad('trailing text');
    return v;
  }

  private bad(why: string): never {
    return fail('index_bad', `json: ${why}`);
  }

  private skipWs(): void {
    for (;;) {
      const c = this.s[this.i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') this.i++;
      else return;
    }
  }

  private value(depth: number): JsonValue {
    if (depth > MAX_DEPTH) this.bad('too deep');
    const c = this.s[this.i];
    if (c === '{') return this.object(depth);
    if (c === '[') return this.array(depth);
    if (c === '"') return this.string();
    if (c === 't') return this.literal('true', true);
    if (c === 'f') return this.literal('false', false);
    if (c === 'n') return this.literal('null', null);
    if (c !== undefined && c >= '0' && c <= '9') return this.number();
    return this.bad('unexpected character');
  }

  private literal<T extends boolean | null>(word: string, value: T): T {
    if (this.s.startsWith(word, this.i)) {
      this.i += word.length;
      return value;
    }
    return this.bad('bad literal');
  }

  private number(): number {
    const start = this.i;
    while (this.i < this.s.length && this.s[this.i] >= '0' && this.s[this.i] <= '9') this.i++;
    const token = this.s.slice(start, this.i);
    if (token.length > 1 && token[0] === '0') this.bad('leading zero');
    const next = this.s[this.i];
    if (next === '.' || next === 'e' || next === 'E') this.bad('not an integer token');
    if (token.length > 16) this.bad('number too large');
    const n = Number(token);
    if (!Number.isSafeInteger(n)) this.bad('number too large');
    return n;
  }

  private string(): string {
    this.i++; // opening quote
    let out = '';
    for (;;) {
      if (this.i >= this.s.length) this.bad('unterminated string');
      const c = this.s[this.i++];
      if (c === '"') {
        if (!out.isWellFormed()) this.bad('lone surrogate');
        return out;
      }
      const code = c.charCodeAt(0);
      if (code < 0x20) this.bad('control character in string');
      if (c !== '\\') {
        out += c;
        continue;
      }
      const e = this.s[this.i++];
      switch (e) {
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'u': out += String.fromCharCode(this.hex4()); break;
        default: this.bad('bad escape');
      }
    }
  }

  private hex4(): number {
    const h = this.s.slice(this.i, this.i + 4);
    if (!/^[0-9a-fA-F]{4}$/.test(h)) this.bad('bad \\u escape');
    this.i += 4;
    return parseInt(h, 16);
  }

  private array(depth: number): JsonValue[] {
    this.i++;
    const out: JsonValue[] = [];
    this.skipWs();
    if (this.s[this.i] === ']') {
      this.i++;
      return out;
    }
    for (;;) {
      this.skipWs();
      out.push(this.value(depth + 1));
      this.skipWs();
      const c = this.s[this.i++];
      if (c === ',') continue;
      if (c === ']') return out;
      this.bad('expected , or ]');
    }
  }

  private object(depth: number): JsonObject {
    this.i++;
    const out: JsonObject = Object.create(null) as JsonObject;
    this.skipWs();
    if (this.s[this.i] === '}') {
      this.i++;
      return out;
    }
    for (;;) {
      this.skipWs();
      if (this.s[this.i] !== '"') this.bad('expected a key');
      const key = this.string();
      if (Object.prototype.hasOwnProperty.call(out, key)) this.bad('duplicate key');
      this.skipWs();
      if (this.s[this.i++] !== ':') this.bad('expected :');
      this.skipWs();
      out[key] = this.value(depth + 1);
      this.skipWs();
      const c = this.s[this.i++];
      if (c === ',') continue;
      if (c === '}') return out;
      this.bad('expected , or }');
    }
  }
}
