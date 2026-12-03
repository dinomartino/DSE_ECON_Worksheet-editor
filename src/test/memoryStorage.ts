import { vi } from 'vitest';

/**
 * A `Storage` held in memory, put on a stubbed `window` for code that reads
 * `window.localStorage` (device-only preferences). Shared fixture (k-0689): new tests use
 * this rather than writing their own.
 */
export function memoryStorage(seed: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key) => map.get(key) ?? null,
    key: (index) => [...map.keys()][index] ?? null,
    removeItem: (key) => void map.delete(key),
    setItem: (key, value) => void map.set(key, String(value)),
  };
}

/** Stub `window.localStorage` with a fresh memory store; undo with `vi.unstubAllGlobals()`. */
export function stubLocalStorage(seed: Record<string, string> = {}): Storage {
  const storage = memoryStorage(seed);
  vi.stubGlobal('window', { localStorage: storage });
  return storage;
}
