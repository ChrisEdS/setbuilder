"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

export const ID3_COLORS = [
  { id: 1, key: "library.filter.color.pink" },
  { id: 2, key: "library.filter.color.red" },
  { id: 3, key: "library.filter.color.orange" },
  { id: 4, key: "library.filter.color.yellow" },
  { id: 5, key: "library.filter.color.green" },
  { id: 6, key: "library.filter.color.aqua" },
  { id: 7, key: "library.filter.color.blue" },
  { id: 8, key: "library.filter.color.purple" },
] as const;

/** One-click genre chips — names rekordbox already uses in most DJ crates. */
export const ID3_GENRE_CHIPS = [
  "House",
  "Tech House",
  "Bounce",
  "Techno",
  "Melodic Techno",
  "Deep House",
  "Organic House",
  "Downtempo",
  "Progressive House",
  "Trance",
  "Drum & Bass",
  "Afro House",
  "Indie Dance",
  "Hard Techno",
] as const;

export const ID3_GENRE_CATALOG = [
  ...ID3_GENRE_CHIPS,
  "Ambient",
  "Breaks",
  "Disco",
  "Dubstep",
  "Electronica",
  "Garage",
  "Hip Hop",
  "Jazz",
  "Melodic House",
  "Minimal",
  "Peak Time Techno",
  "Pop",
  "R&B",
  "Soul",
] as const;

export function Id3GenreField({
  value,
  suggestions,
  ariaLabel,
  placeholder,
  onChange,
}: {
  value: string;
  suggestions: readonly string[];
  ariaLabel: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const query = value.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!query) return [...suggestions];
    const exact = suggestions.some((name) => name.toLowerCase() === query);
    if (exact) return [...suggestions];
    return suggestions.filter((name) => name.toLowerCase().includes(query));
  }, [query, suggestions]);
  const showMenu = open && matches.length > 0 && box != null;

  function placeFrom(el: HTMLElement) {
    const rect = el.getBoundingClientRect();
    const width = Math.min(18 * 16, Math.max(rect.width, 11 * 16));
    const height = Math.min(Math.max(matches.length, 1), 8) * 28 + 8;
    const gap = 4;
    const below = rect.bottom + gap;
    const top =
      window.innerHeight - below < height && rect.top - gap - height > 8
        ? rect.top - gap - height
        : below;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    setBox({ top, left, width });
  }

  useEffect(() => {
    if (!open) return;
    const onMove = () => {
      const el = inputRef.current;
      if (el) placeFrom(el);
    };
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, matches.length]);

  function pick(name: string) {
    onChange(name);
    setOpen(false);
  }

  return (
    <>
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded={showMenu}
        aria-controls={showMenu ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          showMenu && matches[active] ? `${listId}-opt-${active}` : undefined
        }
        value={value}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        aria-label={ariaLabel}
        onFocus={(event) => {
          setActive(0);
          setOpen(true);
          placeFrom(event.currentTarget);
        }}
        onClick={(event) => {
          setOpen(true);
          placeFrom(event.currentTarget);
        }}
        onChange={(event) => {
          onChange(event.target.value);
          setActive(0);
          setOpen(true);
          placeFrom(event.currentTarget);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (matches.length === 0) return;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setOpen(true);
            setActive((index) => Math.min(matches.length - 1, open ? index + 1 : 0));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            setActive((index) => Math.max(0, index - 1));
          } else if (event.key === "Enter" && open) {
            event.preventDefault();
            const name = matches[active];
            if (name) pick(name);
          } else if (event.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {showMenu
        ? createPortal(
            <ul
              id={listId}
              className="id3-genre-suggest"
              role="listbox"
              aria-label={ariaLabel}
              style={{
                position: "fixed",
                zIndex: 200,
                top: box.top,
                left: box.left,
                width: box.width,
                maxHeight: "12.5rem",
                margin: 0,
                padding: "0.2rem 0",
                overflowX: "hidden",
                overflowY: "auto",
                listStyle: "none",
                background: "#161616",
                color: "#f4f4f4",
                border: "1px solid rgba(255, 255, 255, 0.16)",
                borderRadius: 8,
                boxShadow: "0 14px 32px rgba(0, 0, 0, 0.5)",
                boxSizing: "border-box",
              }}
              onMouseDown={(event) => event.preventDefault()}
            >
              {matches.map((name, index) => (
                <li key={name} role="presentation" style={{ margin: 0, padding: 0 }}>
                  <button
                    type="button"
                    id={`${listId}-opt-${index}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === active}
                    className={
                      "id3-genre-suggest-item" + (index === active ? " is-active" : "")
                    }
                    style={{
                      display: "block",
                      width: "100%",
                      margin: 0,
                      padding: "0.28rem 0.65rem",
                      border: 0,
                      borderRadius: 0,
                      background: index === active ? "#2c2c2c" : "transparent",
                      color: "#f4f4f4",
                      fontFamily: "inherit",
                      fontSize: "0.75rem",
                      fontWeight: 400,
                      letterSpacing: "inherit",
                      lineHeight: 1.3,
                      textAlign: "left",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      cursor: "pointer",
                    }}
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      pick(name);
                    }}
                  >
                    {name}
                  </button>
                </li>
              ))}
            </ul>,
            document.body,
          )
        : null}
    </>
  );
}
