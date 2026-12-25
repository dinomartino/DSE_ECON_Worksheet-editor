import { newId } from '@/model/factories';
import { isNewerThanBuild } from '@/model/migrations';
import type { Worksheet } from '@/model/types';
import { isDesktop } from '@/platform';
import { adoptRefused, holdsExpected, NewerDocumentError, parseWorksheet, stringifyWorksheet, summarize } from './document';
import type { AdoptExpect, ListOptions, TrashedSummary, WorksheetStore, WorksheetSummary } from './types';
import { kindRepairs, usableSummaries, withKindRepairs, withSummaryFirst } from './summaries';
import { settleTrash, untrashed, usableTrash } from './trash';
import {
  copyAssignment,
  forgetDocuments,
  isEmptyFolders,
  parseFolders,
  serializeFolders,
  type FolderState,
} from './folders';
import type { PatternFile } from './patterns';
import { GRAPH_SUFFIX, GRAPHS_DIR, type GraphFiles } from './graphs';
import { sha256 } from '@/sync/hash';

/**
 * The desktop store: real files under the app's data directory.
 *
 * Mirrors `LocalStorageWorksheetStore` exactly — same two halves (a document per id,
 * plus an index the start screen reads), same per-row validation, same ordering, same
 * rename-by-re-save. Only the medium differs, so a behaviour that holds on the web
 * holds here.
 *
 * Paths are relative and resolved against `BaseDirectory.AppData`, which is the only
 * tree the shell grants (`$APPDATA/**`). Everything in `@tauri-apps/plugin-fs` is
 * reached through a dynamic import so the web bundle never loads it.
 */

/** The worksheets directory, relative to `$APPDATA`. */
export const WORKSHEETS_DIR = 'worksheets';
/** Every stored document is `<id>` plus this. */
export const WORKSHEET_SUFFIX = '.worksheet.json';
const DIR = WORKSHEETS_DIR;
const SUFFIX = WORKSHEET_SUFFIX;
const INDEX = `${DIR}/index.json`;
const docPath = (id: string) => `${DIR}/${id}${SUFFIX}`;
/** A paper's file while it is written (`writeDocument`). */
const TEMP_SUFFIX = '.tmp';
/**
 * Trash is a subdirectory with its own index. Every build's index rebuild scans only
 * `worksheets/` itself and its `clear()` only removes `*.worksheet.json` + `index.json`
 * there, so no build — older ones included — can list or clear a trashed file.
 */
const TRASH_DIR = `${DIR}/trash`;
const TRASH_INDEX = `${TRASH_DIR}/index.json`;
const trashPath = (id: string) => `${TRASH_DIR}/${id}${SUFFIX}`;
/**
 * Folders and the document→folder map (§ folders.ts), beside `index.json`. Not a
 * `*.worksheet.json`, so no build's rebuild-by-scan reads it as a document, and not
 * `index.json`, so an older build's `clear()` leaves it (harmless: it names no file).
 */
const FOLDERS = `${DIR}/folders.json`;
/** The 題型 registry (§ patterns.ts), beside `folders.json` and for the same reasons. */
export const PATTERNS_FILE = `${DIR}/patterns.json`;

/** Absolute path of `$APPDATA/worksheets` on desktop; `undefined` on the web. */
export async function savedWorksheetsFolder(): Promise<string | undefined> {
  if (!isDesktop()) return undefined;
  const { appDataDir, join } = await import('@tauri-apps/api/path');
  return join(await appDataDir(), DIR);
}

/** Absolute path of a stored document's file on desktop; `undefined` on the web. */
export async function savedWorksheetPath(id: string): Promise<string | undefined> {
  if (!isDesktop()) return undefined;
  const { appDataDir, join } = await import('@tauri-apps/api/path');
  return join(await appDataDir(), DIR, `${id}${SUFFIX}`);
}

type Fs = typeof import('@tauri-apps/plugin-fs');

/** The question bank's derived index (§ src/library/bankBackend.ts), relative to `$APPDATA`. */
const LIBRARY_DIR = `${DIR}/library`;
/** One file per document: `<encoded docId>.json`. */
export const LIBRARY_DOCS_DIR = `${LIBRARY_DIR}/docs`;
/** The single file unreleased builds wrote; read once to migrate, then removed. */
export const LIBRARY_INDEX = `${LIBRARY_DIR}/index.json`;
const LIBRARY_DOC_SUFFIX = '.json';
const libraryDocPath = (id: string) => `${LIBRARY_DOCS_DIR}/${encodeURIComponent(id)}${LIBRARY_DOC_SUFFIX}`;

/**
 * The bank index's per-document files. A subdirectory, so no build's rebuild-by-scan or
 * `clear()` reads them as documents. Inert on the web. Errors propagate; the index treats
 * them as "rebuild".
 */
let libraryFsModule: Promise<Fs> | undefined;
/** The fs plugin, imported once for the library and sync files (dynamic: never in the web bundle). */
const libraryFs = (): Promise<Fs> => (libraryFsModule ??= import('@tauri-apps/plugin-fs'));

export const libraryDocFiles = {
  async ids(): Promise<string[]> {
    if (!isDesktop()) return [];
    const fs = await libraryFs();
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(LIBRARY_DOCS_DIR, opts))) return [];
    return (await fs.readDir(LIBRARY_DOCS_DIR, opts))
      .map((entry) => entry.name ?? '')
      .filter((name) => name.endsWith(LIBRARY_DOC_SUFFIX))
      .flatMap((name) => {
        try {
          return [decodeURIComponent(name.slice(0, -LIBRARY_DOC_SUFFIX.length))];
        } catch {
          return [];
        }
      });
  },
  async read(id: string): Promise<string | undefined> {
    if (!isDesktop()) return undefined;
    const fs = await libraryFs();
    const opts = { baseDir: fs.BaseDirectory.AppData };
    // One call, not `exists` then a read: loading the index reads every file.
    return fs.readTextFile(libraryDocPath(id), opts).catch(() => undefined);
  },
  async write(id: string, text: string): Promise<void> {
    if (!isDesktop()) return;
    const fs = await libraryFs();
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(LIBRARY_DOCS_DIR, opts))) await fs.mkdir(LIBRARY_DOCS_DIR, { ...opts, recursive: true });
    await fs.writeTextFile(libraryDocPath(id), text, opts);
  },
  async remove(id: string): Promise<void> {
    if (!isDesktop()) return;
    const fs = await libraryFs();
    const opts = { baseDir: fs.BaseDirectory.AppData };
    const path = libraryDocPath(id);
    if (await fs.exists(path, opts)) await fs.remove(path, opts);
  },
  async clear(): Promise<void> {
    if (!isDesktop()) return;
    const fs = await libraryFs();
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(LIBRARY_DOCS_DIR, opts))) return;
    for (const entry of await fs.readDir(LIBRARY_DOCS_DIR, opts)) {
      if (!entry.name?.endsWith(LIBRARY_DOC_SUFFIX)) continue;
      // Keep going: one undeletable file must not keep the rest.
      await fs.remove(`${LIBRARY_DOCS_DIR}/${entry.name}`, opts).catch(() => undefined);
    }
  },
};

/** The legacy single file, `worksheets/library/index.json`. Inert on the web. */
export const libraryIndexFile = {
  async read(): Promise<string | undefined> {
    if (!isDesktop()) return undefined;
    const fs = await libraryFs();
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(LIBRARY_INDEX, opts))) return undefined;
    return fs.readTextFile(LIBRARY_INDEX, opts);
  },
  async remove(): Promise<void> {
    if (!isDesktop()) return;
    const fs = await libraryFs();
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (await fs.exists(LIBRARY_INDEX, opts)) await fs.remove(LIBRARY_INDEX, opts);
  },
};

/** `worksheets/library/pack.json`: every document's rows in one file, a cache of `docs/` (§ bankBackend.ts). */
export const LIBRARY_PACK = `${LIBRARY_DIR}/pack.json`;
/** `worksheets/library/journal.json`: the documents whose `docs/` file changed since the pack was written. */
export const LIBRARY_JOURNAL = `${LIBRARY_DIR}/journal.json`;

/** One whole text file under `worksheets/library/`, written through a temp file and a rename. Inert on the web. */
function libraryTextFile(path: string) {
  return {
    async read(): Promise<string | undefined> {
      if (!isDesktop()) return undefined;
      const fs = await libraryFs();
      // No `exists` first: one call, and a missing file is `undefined` like any unreadable one.
      return fs.readTextFile(path, { baseDir: fs.BaseDirectory.AppData }).catch(() => undefined);
    },
    async write(text: string): Promise<void> {
      if (!isDesktop()) return;
      const fs = await libraryFs();
      const opts = { baseDir: fs.BaseDirectory.AppData };
      if (!(await fs.exists(LIBRARY_DIR, opts))) await fs.mkdir(LIBRARY_DIR, { ...opts, recursive: true });
      const temp = `${path}.tmp`;
      await fs.writeTextFile(temp, text, opts);
      try {
        await fs.rename(temp, path, { oldPathBaseDir: opts.baseDir, newPathBaseDir: opts.baseDir });
      } catch {
        await fs.writeTextFile(path, text, opts);
        await fs.remove(temp, opts).catch(() => undefined);
      }
    },
    async remove(): Promise<void> {
      if (!isDesktop()) return;
      const fs = await libraryFs();
      await fs.remove(path, { baseDir: fs.BaseDirectory.AppData }).catch(() => undefined);
    },
  };
}

export const libraryPackFile = libraryTextFile(LIBRARY_PACK);
export const libraryJournalFile = libraryTextFile(LIBRARY_JOURNAL);

/** Sync state, beside (never inside) `worksheets/`: no build's scan or `clear()` reaches it. */
export const SYNC_DIR = 'sync';

/** `sync/base-<hash of sourceId>.json`: a filename any source id maps to safely. */
export function syncBasePath(sourceId: string): string {
  return `${SYNC_DIR}/base-${sha256(sourceId).slice(0, 32)}.json`;
}

/**
 * One source's sync base (§ src/sync/persistentBase.ts), as whole text. Inert on the web.
 * A write goes to a temp file renamed over the old one, never in place: a crash leaves the
 * old base or the new, and a refused rename loses only this write (the base lags, which is safe).
 */
export function syncBaseFile(sourceId: string) {
  const path = syncBasePath(sourceId);
  const temp = `${path}.tmp`;
  return {
    async read(): Promise<string | undefined> {
      if (!isDesktop()) return undefined;
      const fs = await libraryFs();
      return fs.readTextFile(path, { baseDir: fs.BaseDirectory.AppData }).catch(() => undefined);
    },
    async write(text: string): Promise<void> {
      if (!isDesktop()) return;
      const fs = await libraryFs();
      const opts = { baseDir: fs.BaseDirectory.AppData };
      if (!(await fs.exists(SYNC_DIR, opts))) await fs.mkdir(SYNC_DIR, { ...opts, recursive: true });
      await fs.writeTextFile(temp, text, opts);
      try {
        await fs.rename(temp, path, { oldPathBaseDir: opts.baseDir, newPathBaseDir: opts.baseDir });
      } catch (error) {
        await fs.remove(temp, opts).catch(() => undefined);
        throw error;
      }
    },
    /** Throws if the file stays: a forgotten base must really be gone. */
    async remove(): Promise<void> {
      if (!isDesktop()) return;
      const fs = await libraryFs();
      const opts = { baseDir: fs.BaseDirectory.AppData };
      if (await fs.exists(path, opts)) await fs.remove(path, opts);
      await fs.remove(temp, opts).catch(() => undefined);
    },
  };
}

/**
 * Text access to `worksheets/patterns.json` (§ patterns.ts). Inert on the web. Written
 * through a temp file and a rename; an unreadable one is set aside beside it first. Neither
 * name is a `*.worksheet.json`, so no build's rebuild-by-scan reads them.
 */
export const patternsFile: PatternFile = {
  async read(): Promise<string | undefined> {
    if (!isDesktop()) return undefined;
    const fs = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(PATTERNS_FILE, opts))) return undefined;
    return fs.readTextFile(PATTERNS_FILE, opts);
  },
  async write(text: string | undefined): Promise<void> {
    if (!isDesktop()) return;
    const fs = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (text === undefined) {
      if (await fs.exists(PATTERNS_FILE, opts)) await fs.remove(PATTERNS_FILE, opts);
      return;
    }
    if (!(await fs.exists(DIR, opts))) await fs.mkdir(DIR, { ...opts, recursive: true });
    // Whole or not at all: write beside it, then rename over it. Should the rename be
    // refused, write in place rather than lose the change.
    const temp = `${PATTERNS_FILE}.tmp`;
    await fs.writeTextFile(temp, text, opts);
    try {
      await fs.rename(temp, PATTERNS_FILE, { oldPathBaseDir: opts.baseDir, newPathBaseDir: opts.baseDir });
    } catch {
      await fs.writeTextFile(PATTERNS_FILE, text, opts);
      await fs.remove(temp, opts).catch(() => undefined);
    }
  },
  /** An unreadable registry is kept as `worksheets/patterns.corrupt-<time>.json`. */
  async setAside(text: string): Promise<void> {
    if (!isDesktop()) return;
    const fs = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(DIR, opts))) await fs.mkdir(DIR, { ...opts, recursive: true });
    await fs.writeTextFile(`${DIR}/patterns.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, text, opts);
  },
};

/**
 * Saved graphs (§ graphs.ts) as `worksheets/graphs/<id>.graph.json`: a subdirectory, so
 * no build's rebuild-by-scan or `clear()` of `worksheets/` reads them. Inert on the web.
 */
export const graphDirFiles: GraphFiles = {
  async ids(): Promise<string[]> {
    if (!isDesktop()) return [];
    const fs = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(GRAPHS_DIR, opts))) return [];
    return (await fs.readDir(GRAPHS_DIR, opts))
      .map((entry) => entry.name ?? '')
      .filter((name) => name.endsWith(GRAPH_SUFFIX))
      .map((name) => name.slice(0, -GRAPH_SUFFIX.length));
  },
  async read(id: string): Promise<string | undefined> {
    if (!isDesktop()) return undefined;
    const fs = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: fs.BaseDirectory.AppData };
    const path = `${GRAPHS_DIR}/${id}${GRAPH_SUFFIX}`;
    if (!(await fs.exists(path, opts))) return undefined;
    return fs.readTextFile(path, opts);
  },
  async write(id: string, text: string): Promise<void> {
    if (!isDesktop()) return;
    const fs = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(GRAPHS_DIR, opts))) await fs.mkdir(GRAPHS_DIR, { ...opts, recursive: true });
    await fs.writeTextFile(`${GRAPHS_DIR}/${id}${GRAPH_SUFFIX}`, text, opts);
  },
  async remove(id: string): Promise<void> {
    if (!isDesktop()) return;
    const fs = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: fs.BaseDirectory.AppData };
    const path = `${GRAPHS_DIR}/${id}${GRAPH_SUFFIX}`;
    if (await fs.exists(path, opts)) await fs.remove(path, opts);
  },
  async clear(): Promise<void> {
    if (!isDesktop()) return;
    const fs = await import('@tauri-apps/plugin-fs');
    const opts = { baseDir: fs.BaseDirectory.AppData };
    if (!(await fs.exists(GRAPHS_DIR, opts))) return;
    for (const entry of await fs.readDir(GRAPHS_DIR, opts)) {
      if (!entry.name?.endsWith(GRAPH_SUFFIX)) continue;
      try {
        await fs.remove(`${GRAPHS_DIR}/${entry.name}`, opts);
      } catch {
        // Keep going: one undeletable file must not keep the rest.
      }
    }
  },
};

/**
 * Every mutation runs alone, in call order (`exclusive`): each rewrites `index.json` (or the
 * Trash index) from a read of it, across many IPC awaits, so two at once would drop a row:
 * a file intact but unreachable. Methods named `…Now` run inside the queue and never call a
 * public mutation, which would wait for itself.
 */
export class FileWorksheetStore implements WorksheetStore {
  private fsModule: Promise<Fs> | undefined;
  private readonly now: () => number;
  private tail: Promise<unknown> = Promise.resolve();
  private checkedUnlisted = false;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** After every mutation already called; a failed one does not stop the next. */
  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const run = this.tail.then(work, work);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private fs(): Promise<Fs> {
    this.fsModule ??= import('@tauri-apps/plugin-fs');
    return this.fsModule;
  }

  /** The options every call passes: relative path, resolved under the app data dir. */
  private async base(): Promise<{ baseDir: number }> {
    const fs = await this.fs();
    return { baseDir: fs.BaseDirectory.AppData };
  }

  /** The worksheets directory exists before anything tries to write into it. */
  private async ensureDir(): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(DIR, opts))) {
      await fs.mkdir(DIR, { ...opts, recursive: true });
    }
  }

  private async readIndex(): Promise<WorksheetSummary[] | undefined> {
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(INDEX, opts))) return undefined;
    try {
      return usableSummaries(JSON.parse(await fs.readTextFile(INDEX, opts)));
    } catch {
      // The index file itself is unreadable — nothing here can be salvaged per entry,
      // but unlike the web the documents are still findable by name (§ rebuild).
      return undefined;
    }
  }

  private async writeIndex(summaries: WorksheetSummary[]): Promise<void> {
    const fs = await this.fs();
    await this.ensureDir();
    await fs.writeTextFile(INDEX, JSON.stringify(summaries, null, 2), await this.base());
  }

  /**
   * The desktop store's advantage over `localStorage`: a lost index is recoverable.
   *
   * On the web the index is the only list of what exists — a browser cannot enumerate
   * its own keys by meaning, and a document whose summary is gone is unreachable. Here
   * the documents are *files with names*, so when `index.json` is missing or corrupt we
   * scan the directory, re-derive a summary from each document (through the migration
   * chain, so old files rebuild correctly), and write the index back. A file the parser
   * rejects is skipped rather than aborting the scan — one bad document must not hide
   * the rest, the same rule as one bad index row.
   */
  private async rebuildIndex(): Promise<WorksheetSummary[]> {
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(DIR, opts))) return [];
    const entries = await fs.readDir(DIR, opts);
    const rebuilt: WorksheetSummary[] = [];
    for (const entry of entries) {
      if (!entry.name?.endsWith(SUFFIX)) continue;
      try {
        const raw = await fs.readTextFile(`${DIR}/${entry.name}`, opts);
        rebuilt.push(summarize(parseWorksheet(raw)));
      } catch {
        // Unreadable or unmigratable — leave it on disk, just out of the list.
      }
    }
    const sorted = usableSummaries(rebuilt);
    if (sorted.length > 0) await this.writeIndex(sorted);
    return sorted;
  }

  /** Queued: a rebuild or a kind repair writes the index. Unreadable: `[]`, or with `strict` the error. */
  list(options?: ListOptions): Promise<WorksheetSummary[]> {
    return this.exclusive(() => (options?.strict ? this.listNow() : this.listNow().catch(() => [])));
  }

  /** Rejects when the index cannot be read: a rewrite from `[]` would drop every row. */
  private async listNow(): Promise<WorksheetSummary[]> {
    const index = await this.readIndex();
    if (index) return this.repairKinds(await this.withUnlisted(index));
    return this.rebuildIndex();
  }

  /**
   * Once per start: a paper whose file is here but whose row is not (the app ended between the two
   * writes, two copies ran at once, a file put back by hand) could not be reached from any screen.
   */
  private async withUnlisted(rows: WorksheetSummary[]): Promise<WorksheetSummary[]> {
    if (this.checkedUnlisted) return rows;
    this.checkedUnlisted = true;
    try {
      const fs = await this.fs();
      const opts = await this.base();
      const listed = new Set(rows.map((row) => row.id));
      const found: WorksheetSummary[] = [];
      for (const entry of await fs.readDir(DIR, opts)) {
        const id = entry.name?.endsWith(SUFFIX) ? entry.name.slice(0, -SUFFIX.length) : undefined;
        if (!id || listed.has(id)) continue;
        try {
          const worksheet = parseWorksheet(await fs.readTextFile(`${DIR}/${entry.name}`, opts));
          // Another paper's file under this name is not this row's: left alone, as before.
          if (worksheet.id === id) found.push(summarize(worksheet));
        } catch {
          // Will not read: stays on disk, out of the list, as in a rebuild.
        }
      }
      if (found.length === 0) return rows;
      const all = usableSummaries([...rows, ...found]);
      await this.writeIndex(all);
      return all;
    } catch {
      return rows;
    }
  }

  /**
   * A row an older build wrote (or v0.5.0 rebuilt) gets its `kind` from the document,
   * once, written back into a fresh read of the index (§ kindRepairs).
   */
  private async repairKinds(rows: WorksheetSummary[]): Promise<WorksheetSummary[]> {
    const repairs = await kindRepairs(rows, (id) => this.load(id));
    if (repairs.size === 0) return rows;
    const listed = rows.map((row) => repairs.get(row.id) ?? row);
    try {
      const fs = await this.fs();
      const opts = await this.base();
      const next = withKindRepairs(JSON.parse(await fs.readTextFile(INDEX, opts)), repairs);
      await fs.writeTextFile(INDEX, JSON.stringify(next, null, 2), opts);
      return usableSummaries(next);
    } catch {
      // Not written back: listed right anyway, and tried again next time.
      return listed;
    }
  }

  load(id: string): Promise<Worksheet | undefined> {
    return this.readDocument(docPath(id));
  }

  /**
   * `undefined` only when no file is there. One that would not read or parse rejects, as on the
   * web: answered as missing, the start screen dropped its row and deleted the file (`openSaved`),
   * and sync took it for a paper deleted here (`run.ts:confirmGone`).
   */
  private async readDocument(path: string): Promise<Worksheet | undefined> {
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(path, opts))) return undefined;
    return parseWorksheet(await fs.readTextFile(path, opts));
  }

  save(worksheet: Worksheet): Promise<void> {
    return this.exclusive(() => this.writeNow(worksheet));
  }

  /** The trashed file, which `load` never reads (it is a separate file here). */
  loadTrashed(id: string): Promise<Worksheet | undefined> {
    return this.readDocument(trashPath(id));
  }

  /**
   * Only the live file is guarded (§ adoptRefused): a trashed copy is a separate file.
   * `expect` is checked in the queue, so no other write of this store lands between.
   */
  adopt(worksheet: Worksheet, expect?: AdoptExpect): Promise<void | 'changed'> {
    return this.exclusive(async () => {
      if (expect !== undefined && !holdsExpected(await this.storedNow(worksheet.id), expect)) return 'changed';
      await this.writeNow(worksheet, true);
    });
  }

  /** The files as they are: live first (a restore can leave both). */
  private async storedNow(id: string): Promise<{ place: 'live' | 'trash'; text: string } | null> {
    const fs = await this.fs();
    const opts = await this.base();
    if (await fs.exists(docPath(id), opts)) return { place: 'live', text: await fs.readTextFile(docPath(id), opts) };
    if (await fs.exists(trashPath(id), opts)) return { place: 'trash', text: await fs.readTextFile(trashPath(id), opts) };
    return null;
  }

  private async writeNow(worksheet: Worksheet, adopting = false): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    if (adopting) {
      const stored = (await fs.exists(docPath(worksheet.id), opts))
        ? await fs.readTextFile(docPath(worksheet.id), opts)
        : undefined;
      if (stored !== undefined && adoptRefused(stored, worksheet)) throw new NewerDocumentError();
    } else if (isNewerThanBuild(worksheet) && (await fs.exists(docPath(worksheet.id), opts))) {
      // A newer build's document is never overwritten by this one (§ NewerDocumentError).
      throw new NewerDocumentError();
    }
    await this.ensureDir();
    // The document first: an index row naming a file that is not there yet is the one
    // ordering that can show a row which cannot open.
    await this.writeDocument(docPath(worksheet.id), stringifyWorksheet(worksheet));
    await this.writeIndex(withSummaryFirst(await this.listNow(), summarize(worksheet)));
  }

  /**
   * A paper's file, whole or not at all (k-0831): written beside it as `<id>.worksheet.json.tmp`,
   * then renamed over it. Written in place, an app quit or crash between the truncate and the
   * last byte left a cut-off file that no longer opens: the whole paper lost, not the last edit.
   * The temp name doesn't end in `.worksheet.json`, so no build's scan reads it as a paper.
   * A refused rename (Windows, a file held open) writes in place as before rather than losing
   * the save.
   */
  private async writeDocument(path: string, text: string): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    const temp = `${path}${TEMP_SUFFIX}`;
    await fs.writeTextFile(temp, text, opts);
    try {
      await fs.rename(temp, path, { oldPathBaseDir: opts.baseDir, newPathBaseDir: opts.baseDir });
    } catch {
      await fs.writeTextFile(path, text, opts);
      await fs.remove(temp, opts).catch(() => undefined);
    }
  }

  /**
   * Rename a saved document — `worksheet.name`, never the printed `title`, and through
   * the document rather than the index row, which the next autosave would overwrite.
   */
  rename(id: string, name: string): Promise<void> {
    return this.exclusive(async () => {
      const worksheet = await this.load(id);
      if (!worksheet) return;
      await this.writeNow({ ...worksheet, name, updatedAt: new Date().toISOString() });
    });
  }

  /** Delete the live document for good. A trashed copy is a separate file, left alone. */
  remove(id: string): Promise<void> {
    return this.exclusive(() => this.removeNow(id));
  }

  private async removeNow(id: string): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    const summaries = await this.listNow();
    try {
      if (await fs.exists(docPath(id), opts)) await fs.remove(docPath(id), opts);
    } catch {
      // Already gone; the row still has to go.
    }
    await this.writeIndex(summaries.filter((entry) => entry.id !== id));
    // A trashed copy of the same id keeps its folder, to come back to on Restore.
    if (!(await fs.exists(trashPath(id), opts).catch(() => false))) await this.forgetFolders([id]);
  }

  async readFolders({ strict = false }: { strict?: boolean } = {}): Promise<FolderState> {
    try {
      const fs = await this.fs();
      const opts = await this.base();
      if (!(await fs.exists(FOLDERS, opts))) return parseFolders(undefined);
      return parseFolders(await fs.readTextFile(FOLDERS, opts));
    } catch (error) {
      if (strict) throw error;
      return parseFolders(undefined);
    }
  }

  writeFolders(state: FolderState): Promise<void> {
    return this.exclusive(() => this.writeFoldersNow(state));
  }

  private async writeFoldersNow(state: FolderState): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    if (isEmptyFolders(state) && !state.__unknown) {
      if (await fs.exists(FOLDERS, opts)) await fs.remove(FOLDERS, opts);
      return;
    }
    await this.ensureDir();
    await fs.writeTextFile(FOLDERS, JSON.stringify(serializeFolders(state), null, 2), opts);
  }

  /** Change the folders file only if it holds something to change. Best effort. */
  private async editFolders(recipe: (state: FolderState) => FolderState): Promise<void> {
    try {
      const state = await this.readFolders({ strict: true });
      const next = recipe(state);
      if (next !== state) await this.writeFoldersNow(next);
    } catch {
      // Filing only: a stale assignment names a document that no longer lists.
    }
  }

  private forgetFolders(ids: string[]): Promise<void> {
    if (ids.length === 0) return Promise.resolve();
    return this.editFolders((state) => forgetDocuments(state, ids));
  }

  /**
   * Copy then delete, not `rename`: the text calls are the ones already proven in the
   * shell, and a failure between the two leaves a copy behind, never nothing.
   */
  private async moveFile(from: string, to: string): Promise<string> {
    const fs = await this.fs();
    const opts = await this.base();
    const text = await fs.readTextFile(from, opts);
    await fs.writeTextFile(to, text, opts);
    await fs.remove(from, opts);
    return text;
  }

  private async readTrashIndex(): Promise<TrashedSummary[] | undefined> {
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(TRASH_INDEX, opts))) return undefined;
    try {
      return usableTrash(JSON.parse(await fs.readTextFile(TRASH_INDEX, opts)));
    } catch {
      return undefined;
    }
  }

  private async writeTrashIndex(rows: TrashedSummary[]): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(TRASH_DIR, opts))) await fs.mkdir(TRASH_DIR, { ...opts, recursive: true });
    await fs.writeTextFile(TRASH_INDEX, JSON.stringify(rows, null, 2), opts);
  }

  /** A lost Trash index is rebuilt from the files, each given a fresh retention window. */
  private async trashRows(): Promise<TrashedSummary[]> {
    const index = await this.readTrashIndex();
    if (index) return index;
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(TRASH_DIR, opts))) return [];
    const deletedAt = new Date(this.now()).toISOString();
    const rebuilt: TrashedSummary[] = [];
    for (const entry of await fs.readDir(TRASH_DIR, opts)) {
      if (!entry.name?.endsWith(SUFFIX)) continue;
      try {
        const raw = await fs.readTextFile(`${TRASH_DIR}/${entry.name}`, opts);
        rebuilt.push({ ...summarize(parseWorksheet(raw)), deletedAt });
      } catch {
        // Unreadable — left on disk until the Trash is emptied.
      }
    }
    if (rebuilt.length > 0) await this.writeTrashIndex(rebuilt);
    return rebuilt;
  }

  /**
   * Row, then file, then index: interrupted after the row, `listTrash` drops a row whose
   * file never arrived; after the move, the dangling index row is dropped on open.
   */
  trash(id: string): Promise<void> {
    return this.exclusive(() => this.trashNow(id));
  }

  private async trashNow(id: string): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(docPath(id), opts))) {
      // No file to move, or none that can be seen just now: only its row goes. Never a delete here, or a
      // folder back between two looks (a network home) would lose the paper instead of binning it.
      const rows = await this.listNow();
      await this.writeIndex(rows.filter((entry) => entry.id !== id));
      return;
    }
    const live = await this.listNow();
    const summary =
      live.find((entry) => entry.id === id) ??
      // One that will not read can still be trashed: the file moves as it is.
      (await this.load(id).then((worksheet) => worksheet && summarize(worksheet), () => undefined)) ??
      { id, title: 'Untitled', updatedAt: new Date(this.now()).toISOString() };
    const row: TrashedSummary = { ...summary, deletedAt: new Date(this.now()).toISOString() };
    await this.writeTrashIndex([row, ...(await this.trashRows()).filter((r) => r.id !== id)]);
    await this.moveFile(docPath(id), trashPath(id));
    await this.writeIndex(live.filter((entry) => entry.id !== id));
  }

  /** Rows whose file is gone are dropped; expired ones are deleted here — no timer. */
  listTrash(options?: ListOptions): Promise<TrashedSummary[]> {
    return this.exclusive(() => (options?.strict ? this.listTrashNow() : this.listTrashNow().catch(() => [])));
  }

  private async listTrashNow(): Promise<TrashedSummary[]> {
    const fs = await this.fs();
    const opts = await this.base();
    const rows = await this.trashRows();
    const present: TrashedSummary[] = [];
    for (const row of rows) {
      if (await fs.exists(trashPath(row.id), opts)) present.push(row);
    }
    const { kept, expired, changed } = settleTrash(present, this.now());
    for (const row of expired) {
      try {
        await fs.remove(trashPath(row.id), opts);
      } catch {
        // Already gone.
      }
    }
    await this.forgetUnlessLive(expired.map((row) => row.id));
    if (changed || present.length !== rows.length) await this.writeTrashIndex(kept);
    return kept;
  }

  /**
   * Unlike the web, the trashed copy is its own file, so the id can be live again (an
   * older build re-imported it). Then it comes back beside that one under a new id —
   * a restore never overwrites.
   */
  restore(id: string): Promise<string | undefined> {
    return this.exclusive(() => this.restoreNow(id));
  }

  private async restoreNow(id: string): Promise<string | undefined> {
    const fs = await this.fs();
    const opts = await this.base();
    const rows = await this.trashRows();
    const row = rows.find((entry) => entry.id === id);
    const rest = rows.filter((entry) => entry.id !== id);
    if (!(await fs.exists(trashPath(id), opts))) {
      if (row) await this.writeTrashIndex(rest);
      return undefined;
    }
    const live = await this.listNow();
    if (live.some((entry) => entry.id === id) || (await fs.exists(docPath(id), opts))) {
      const worksheet = parseWorksheet(await fs.readTextFile(trashPath(id), opts));
      const copyId = newId();
      await this.writeNow({ ...worksheet, id: copyId });
      await this.editFolders((state) => copyAssignment(state, id, copyId));
      await fs.remove(trashPath(id), opts);
      await this.writeTrashIndex(rest);
      return copyId;
    }
    await this.ensureDir();
    const text = await this.moveFile(trashPath(id), docPath(id));
    let summary: WorksheetSummary;
    try {
      summary = summarize(parseWorksheet(text));
    } catch {
      summary = row ? untrashed(row) : { id, title: 'Untitled', updatedAt: '' };
    }
    await this.writeIndex(withSummaryFirst(live, summary));
    await this.writeTrashIndex(rest);
    return id;
  }

  purge(id: string): Promise<void> {
    return this.exclusive(async () => {
      const fs = await this.fs();
      const opts = await this.base();
      try {
        if (await fs.exists(trashPath(id), opts)) await fs.remove(trashPath(id), opts);
      } catch {
        // Already gone; the row still has to go.
      }
      await this.writeTrashIndex((await this.trashRows()).filter((row) => row.id !== id));
      await this.forgetUnlessLive([id]);
    });
  }

  /** Purged from Trash: forget the folder, unless the same id is also live. */
  private async forgetUnlessLive(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const fs = await this.fs();
    const opts = await this.base();
    const gone: string[] = [];
    for (const id of ids) {
      if (!(await fs.exists(docPath(id), opts).catch(() => true))) gone.push(id);
    }
    await this.forgetFolders(gone);
  }

  emptyTrash(): Promise<void> {
    return this.exclusive(async () => {
      const trashed = (await this.trashRows().catch(() => [] as TrashedSummary[])).map((r) => r.id);
      await this.clearTrashDir();
      await this.forgetUnlessLive(trashed);
      const fs = await this.fs();
      if (await fs.exists(TRASH_DIR, await this.base())) await this.writeTrashIndex([]);
    });
  }

  /** Every trashed file and the Trash index; anything else in there is not ours. */
  private async clearTrashDir(): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    if (!(await fs.exists(TRASH_DIR, opts))) return;
    for (const entry of await fs.readDir(TRASH_DIR, opts)) {
      if (!entry.name) continue;
      if (!entry.name.endsWith(SUFFIX) && entry.name !== 'index.json') continue;
      try {
        await fs.remove(`${TRASH_DIR}/${entry.name}`, opts);
      } catch {
        // Keep going: one undeletable file must not keep the rest.
      }
    }
  }

  /**
   * Forget every saved document — only this app's own worksheets directory, never the
   * wider app data tree, which other things (window state, settings) also live in.
   * Trash, folders, the 題型 registry and saved graphs included. Queued, so a save already
   * writing (it spans many awaits) finishes first and cannot land after it.
   */
  clear(): Promise<void> {
    return this.exclusive(() => this.clearNow());
  }

  private async clearNow(): Promise<void> {
    const fs = await this.fs();
    const opts = await this.base();
    await this.clearTrashDir();
    await graphDirFiles.clear().catch(() => undefined);
    for (const file of [FOLDERS, PATTERNS_FILE]) {
      try {
        if (await fs.exists(file, opts)) await fs.remove(file, opts);
      } catch {
        // Keep going: the documents matter more than their filing.
      }
    }
    if (!(await fs.exists(DIR, opts))) return;
    for (const entry of await fs.readDir(DIR, opts)) {
      if (!entry.name) continue;
      // A paper's temp file too: a crash between its write and rename leaves one, holding the paper.
      if (!entry.name.endsWith(SUFFIX) && !entry.name.endsWith(`${SUFFIX}${TEMP_SUFFIX}`) && entry.name !== 'index.json') continue;
      try {
        await fs.remove(`${DIR}/${entry.name}`, opts);
      } catch {
        // Keep going: one undeletable file must not leave the rest listed.
      }
    }
  }
}
