/** A copy without `keys`: a field that is cleared leaves no `undefined` behind. */
export function omit<T extends object, K extends keyof T>(value: T, ...keys: K[]): Omit<T, K> {
  const next = { ...value };
  for (const key of keys) delete next[key];
  return next;
}
