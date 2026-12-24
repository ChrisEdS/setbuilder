import type { ReactNode, SVGProps } from "react";

type ActionIconName =
  | "play"
  | "pause"
  | "up"
  | "down"
  | "energy"
  | "cue"
  | "replace"
  | "exchange"
  | "place"
  | "opener"
  | "closer"
  | "pin"
  | "keep"
  | "unsort"
  | "exclude"
  | "rehearse"
  | "remove"
  | "more"
  | "spotify";

const svgProps: SVGProps<SVGSVGElement> = {
  className: "action-icon",
  viewBox: "0 0 24 24",
  width: 18,
  height: 18,
  "aria-hidden": true,
};

export function ActionIcon({ name }: { name: ActionIconName }) {
  if (name === "play") {
    return (
      <svg {...svgProps} data-icon="play" fill="currentColor">
        <path d="M9 6.8v10.4L18 12 9 6.8Z" />
      </svg>
    );
  }
  if (name === "pause") {
    return (
      <svg {...svgProps} data-icon="pause" fill="currentColor">
        <path d="M8 6h2.75v12H8V6Zm5.25 0H16v12h-2.75V6Z" />
      </svg>
    );
  }
  if (name === "spotify") {
    return (
      <svg {...svgProps} data-icon="spotify" fill="currentColor">
        <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.6 14.4c-.2.3-.5.4-.8.2-2.2-1.3-5-1.6-8.3-.9-.3.1-.7-.1-.8-.4-.1-.3.1-.7.4-.8 3.6-.8 6.7-.5 9.2 1 .3.2.4.6.3.9Zm1.1-2.5c-.2.4-.6.5-.9.3-2.5-1.5-6.4-2-9.4-1.1-.4.1-.8-.1-.9-.5-.1-.4.1-.8.5-.9 3.4-1 7.7-.5 10.6 1.2.3.2.4.6.1 1Zm.1-2.6c-3-1.8-8-2-10.9-1.1-.4.1-.9-.1-1-.6-.1-.4.1-.9.6-1 3.3-1 8.8-.8 12.2 1.2.4.2.5.7.3 1.1-.2.3-.7.5-1.2.4Z" />
      </svg>
    );
  }

  const strokes: Record<
    Exclude<ActionIconName, "play" | "pause" | "spotify">,
    ReactNode
  > = {
    up: <path d="m7.5 11 4.5-4.5L16.5 11M12 7v11" />,
    down: <path d="m7.5 13 4.5 4.5L16.5 13M12 17V6" />,
    energy: <path d="m13 3-7 10.5h6.25L11.5 21 19 10.5h-6.25L13 3Z" />,
    cue: (
      <>
        <path d="M4 17h16" />
        <path d="M8 17V9" />
        <path d="M12 17V6" />
        <path d="M16 17v-5" />
        <circle cx="8" cy="8.2" r="1.35" fill="currentColor" stroke="none" />
        <circle cx="12" cy="5.2" r="1.35" fill="currentColor" stroke="none" />
        <circle cx="16" cy="11.2" r="1.35" fill="currentColor" stroke="none" />
      </>
    ),
    // Opposing straight arrows = Ersatz (swap with another track).
    replace: (
      <>
        <path d="M19.5 7.5H9" />
        <path d="m16.5 4.5 3 3-3 3" />
        <path d="M4.5 16.5H15" />
        <path d="m7.5 13.5-3 3 3 3" />
      </>
    ),
    // Playlist bars + curved arrow = Tauschen aus der Playlist (must not match replace).
    exchange: (
      <>
        <path d="M4 7h8" />
        <path d="M4 12h8" />
        <path d="M4 17h5" />
        <path d="M16.5 6.5a4.5 4.5 0 0 1 0 11" />
        <path d="m14.2 15.2 2.3 2.3 2.3-2.3" />
      </>
    ),
    // Arrow into a slot = Einsetzen (alternative into the set).
    place: (
      <>
        <path d="M4 6h7" />
        <path d="M4 12h7" />
        <path d="M4 18h7" />
        <path d="M14 12h6" />
        <path d="m17 9 3 3-3 3" />
      </>
    ),
    opener: (
      <>
        <path d="M7 21V4" />
        <path d="M7 5h10l-2.4 3.4L17 12H7" />
      </>
    ),
    closer: (
      <>
        <path d="M7 21V4" />
        <path d="M7 4h12v8H7z" />
        <path d="M7 4h6v4H7z" fill="currentColor" stroke="none" />
        <path d="M13 8h6v4h-6z" fill="currentColor" stroke="none" />
      </>
    ),
    pin: (
      <>
        <path d="M9 10.5 12 4l3 6.5" />
        <path d="M8 10.5h8" />
        <path d="M12 10.5V20" />
      </>
    ),
    keep: (
      <>
        <path d="M7.5 4.5h9a1 1 0 0 1 1 1V20l-5.5-3.2L6.5 20V5.5a1 1 0 0 1 1-1Z" />
      </>
    ),
    unsort: (
      <>
        <path d="M4.5 7h8" />
        <path d="M4.5 12h5" />
        <path d="M4.5 17h8" />
        <path d="M16 6.5v7" />
        <path d="m13.2 11.2 2.8 2.8 2.8-2.8" />
      </>
    ),
    exclude: (
      <>
        <circle cx="12" cy="12" r="7.25" />
        <path d="M8 8l8 8" />
      </>
    ),
    rehearse: (
      <>
        <path d="M5 8h5" />
        <path d="M9.5 12h5" />
        <path d="M14 16h5" />
        <path d="M10 8v4M14 12v4" />
      </>
    ),
    remove: (
      <>
        <path d="M5 7h14" />
        <path d="M9.5 7V5h5v2" />
        <path d="m8 7 .8 12.5h6.4L16 7" />
        <path d="M10.5 11v5M13.5 11v5" />
      </>
    ),
    more: (
      <>
        <circle cx="6.5" cy="12" r="1.35" fill="currentColor" stroke="none" />
        <circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none" />
        <circle cx="17.5" cy="12" r="1.35" fill="currentColor" stroke="none" />
      </>
    ),
  };

  return (
    <svg
      {...svgProps}
      data-icon={name}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {strokes[name]}
    </svg>
  );
}
