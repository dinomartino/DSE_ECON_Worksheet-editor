import type JSZip from 'jszip';

/** Far past any real backup or Word file; a small zip can unpack to thousands of times its size. */
export const ZIP_LIMITS = { entries: 20_000, entryBytes: 300 * 1024 * 1024, totalBytes: 1024 * 1024 * 1024 };

/** Throws when what a zip says it unpacks to is past the limits, before anything is unpacked. */
export function checkZipSize(zip: JSZip, limits = ZIP_LIMITS): void {
  const entries = Object.values(zip.files);
  let total = 0;
  for (const entry of entries) {
    // JSZip reads each entry's size from the zip's own list and keeps it here, outside its types.
    const size = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    total += size;
    if (size > limits.entryBytes) throw new Error('That file unpacks to more than this app can open.');
  }
  if (entries.length > limits.entries || total > limits.totalBytes) {
    throw new Error('That file unpacks to more than this app can open.');
  }
}
