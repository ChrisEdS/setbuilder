"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Cover that never shows a broken-image icon. Blob URLs from the stick are shown while
 * they live (dead ones are stripped when a draft is read back from storage); anything
 * that fails to load becomes the fallback tile.
 *
 * Transient misses (desktop server restart, stick reconnect) retry a couple of times
 * before the note tile sticks — otherwise a single failed `/api/desktop/artwork`
 * request leaves the setlist on placeholders for the rest of the session.
 */
export function TrackArt({
  url,
  size = 48,
  className,
  fallbackClassName,
}: {
  url: string | null | undefined;
  size?: number;
  className?: string;
  fallbackClassName?: string;
}) {
  const src = url?.trim() || null;
  const [broken, setBroken] = useState<string | null>(null);
  const [generation, setGeneration] = useState(0);
  const [seenSrc, setSeenSrc] = useState(src);
  const attemptsRef = useRef(0);
  const retryTimerRef = useRef<number | null>(null);

  if (src !== seenSrc) {
    setSeenSrc(src);
    setBroken(null);
    setGeneration(0);
    attemptsRef.current = 0;
  }

  useEffect(() => {
    return () => {
      if (retryTimerRef.current != null) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [src]);

  if (!src || broken === src) {
    return (
      <div
        className={
          fallbackClassName ?? (size <= 44 ? "art-fallback sm" : "art-fallback")
        }
        aria-hidden
      />
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={`${src}:${generation}`}
      src={src}
      alt=""
      width={size}
      height={size}
      className={className}
      draggable={false}
      onError={() => {
        if (attemptsRef.current < 2) {
          attemptsRef.current += 1;
          if (retryTimerRef.current != null) {
            window.clearTimeout(retryTimerRef.current);
          }
          retryTimerRef.current = window.setTimeout(() => {
            retryTimerRef.current = null;
            setGeneration((current) => current + 1);
          }, 400 * attemptsRef.current);
          return;
        }
        setBroken(src);
      }}
    />
  );
}
