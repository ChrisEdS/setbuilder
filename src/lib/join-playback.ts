type Deck = Pick<HTMLMediaElement, "play" | "pause" | "ended">;

/** Both decks belong to one start request. A cancelled request no longer owns them. */
export async function startJoinPlayback(
  out: Deck,
  inn: Deck,
  context: Pick<AudioContext, "state" | "resume"> | undefined,
  prepare: () => void,
  isCurrent: () => boolean,
): Promise<boolean> {
  try {
    if (context?.state === "suspended") {
      await context.resume();
      if (!isCurrent()) return false;
    }
    prepare();
    const starting = [inn.play()];
    // Resume can be in the tail of a transition, after the outgoing file ended.
    if (!out.ended) starting.push(out.play());
    await Promise.all(starting);
    return isCurrent();
  } catch {
    // A late rejection must not pause a newer attempt on the same elements.
    if (isCurrent()) {
      out.pause();
      inn.pause();
    }
    return false;
  }
}
