/**
 * What a release or `main` build gets instead of Encrypted cloud's two entry points (k-0857, u-y26t):
 * `next.config.ts` aliases `@/encryptedCloud/controller` and the Storage tab's `StorageWithCloud` here,
 * so none of the cloud code is bundled. Both are already unreachable there (`ENCRYPTED_CLOUD_ENABLED`
 * is false); this keeps the code itself out. Exports the names their importers use.
 */
export async function keptCloudTarget(): Promise<undefined> {
  return undefined;
}

export default function StorageWithCloud(): null {
  return null;
}

/** EditorHost calls it beside `keptCloudTarget`; nothing to check in this build. */
export function scheduleCloudChecks(): void {}
