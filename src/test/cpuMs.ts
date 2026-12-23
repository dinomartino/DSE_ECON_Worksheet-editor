/**
 * CPU milliseconds this test process has used since `since` (`process.cpuUsage()` taken before). For "this stays
 * quick" checks on work done in one go: the clock on the wall also counts the time other programs had the processor,
 * so on a busy machine such a check failed with nothing wrong in the code (k-1040). The budget itself is unchanged.
 */
export function cpuMs(since: NodeJS.CpuUsage): number {
  const { user, system } = process.cpuUsage(since);
  return (user + system) / 1000;
}
