/**
 * One stick mutation at a time: playlist writes, energy/ID3, and cue files
 * share the same volume and must not interleave. Nested work from the same
 * write skips this lock with `alreadyLocked` instead of calling it again.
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

/** Tests only. */
export function resetStickWriteLockForTests(): void {
  chain = Promise.resolve();
}
