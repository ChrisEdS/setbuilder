/**
 * One stick mutation at a time: playlist writes, energy/ID3, and cue files
 * share the same volume and must not interleave.
 */

let chain: Promise<unknown> = Promise.resolve();

export function withStickWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
