"use client";

import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ActionIcon } from "@/components/ActionIcon";
import { EnergyMeter } from "@/components/EnergyMeter";
import { Tip } from "@/components/Hint";
import type { MessageKey } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n/react";
import { energyMenuGate } from "@/lib/energy-menu";
import { SET_SORTS } from "@/lib/sort-set";
import type { SetSortTechnique } from "@/lib/sort-set";

/** A small dropdown on top of <details>: closes on outside click, Escape and after a choice. */
function Menu({
  label,
  ariaLabel,
  primary,
  disabled,
  className,
  title,
  plain,
  children,
}: {
  label: ReactNode;
  ariaLabel?: string;
  primary?: boolean;
  disabled?: boolean;
  className?: string;
  title?: string;
  /** Row pills, not the large toolbar button. */
  plain?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function close(event: Event) {
      const node = ref.current;
      if (!node?.open) return;
      if (event.type === "keydown") {
        if ((event as KeyboardEvent).key !== "Escape") return;
        node.open = false;
        node.querySelector<HTMLElement>("summary")?.focus();
        return;
      }
      if (node.contains(event.target as Node)) return;
      node.open = false;
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  useEffect(() => {
    const node = ref.current;
    if (!node?.classList.contains("sort-menu")) return;

    const margin = 12;

    function place() {
      if (!node?.open) return;
      const summary = node.querySelector("summary");
      const panel = node.querySelector<HTMLElement>(".menu-panel");
      if (!summary || !panel) return;
      const rect = summary.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - margin;
      const above = rect.top - margin;
      const openUp = below < 160 && above > below;
      node.classList.toggle("opens-up", openUp);
      const room = Math.max(0, openUp ? above : below);
      const roomX = node.closest(".set-tools")
        ? window.innerWidth - rect.left - margin
        : rect.right - margin;
      panel.style.setProperty("--sort-room", `${room}px`);
      panel.style.setProperty("--sort-room-x", `${Math.max(0, roomX)}px`);
    }

    let frame = 0;
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }

    node.addEventListener("toggle", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("toggle", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, []);

  useEffect(() => {
    const node = ref.current;
    if (!node?.classList.contains("reshuffle-menu")) return;

    const margin = 12;

    function place() {
      if (!node?.open) return;
      const summary = node.querySelector("summary");
      const panel = node.querySelector<HTMLElement>(".menu-panel");
      if (!summary || !panel) return;
      const rect = summary.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - margin;
      const above = rect.top - margin;
      node.classList.toggle("opens-up", below < 280 && above > below);
      panel.style.setProperty(
        "--reshuffle-room-x",
        `${Math.max(0, window.innerWidth - rect.left - margin)}px`,
      );
    }

    let frame = 0;
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }

    node.addEventListener("toggle", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("toggle", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, []);

  useEffect(() => {
    const node = ref.current;
    if (
      !node?.classList.contains("stick-set-energy-menu") &&
      !node?.classList.contains("stick-set-magic-menu")
    ) {
      return;
    }

    const margin = 12;

    function place() {
      if (!node?.open) return;
      const summary = node.querySelector("summary");
      const panel = node.querySelector<HTMLElement>(".menu-panel");
      if (!summary || !panel) return;
      const rect = summary.getBoundingClientRect();
      const width = Math.min(22.5 * 16, window.innerWidth - margin * 2);
      const left = Math.min(
        Math.max(margin, rect.right - width),
        window.innerWidth - width - margin,
      );
      const below = window.innerHeight - rect.bottom - margin;
      const above = rect.top - margin;
      const openUp = below < 220 && above > below;
      node.classList.toggle("opens-up", openUp);
      panel.style.position = "fixed";
      panel.style.left = `${left}px`;
      panel.style.right = "auto";
      panel.style.width = `${width}px`;
      panel.style.zIndex = "120";
      if (openUp) {
        panel.style.top = "auto";
        panel.style.bottom = `${window.innerHeight - rect.top + 6}px`;
        panel.style.maxHeight = `${Math.max(160, above)}px`;
      } else {
        panel.style.bottom = "auto";
        panel.style.top = `${rect.bottom + 6}px`;
        panel.style.maxHeight = `${Math.max(160, below)}px`;
      }
      panel.style.overflowY = "auto";
    }

    let frame = 0;
    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    }

    node.addEventListener("toggle", schedule);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("toggle", schedule);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, []);

  /** Arrow keys move through the items, like any menu. */
  function onKeyDown(event: ReactKeyboardEvent<HTMLDetailsElement>) {
    const node = ref.current;
    if (!node) return;
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (!keys.includes(event.key)) return;
    const items = [
      ...node.querySelectorAll<HTMLButtonElement>(
        '[role="menuitem"]:not(:disabled), [role="menuitemradio"]:not(:disabled)',
      ),
    ];
    if (!items.length) return;
    event.preventDefault();
    if (!node.open) node.open = true;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = 0;
    if (event.key === "ArrowDown") next = current < 0 ? 0 : (current + 1) % items.length;
    if (event.key === "ArrowUp") next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    if (event.key === "End") next = items.length - 1;
    items[next].focus();
  }

  return (
    <details
      ref={ref}
      className={["menu", disabled ? "menu-disabled" : "", className].filter(Boolean).join(" ")}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        if (disabled) event.preventDefault();
      }}
    >
      <summary
        className={
          plain ? "menu-trigger" : primary ? "btn menu-trigger" : "btn ghost menu-trigger"
        }
        aria-label={ariaLabel}
        title={title}
        aria-haspopup="menu"
        aria-disabled={disabled}
      >
        {label}
      </summary>
      <div
        className="menu-panel"
        role="menu"
        onClick={() => {
          if (ref.current) ref.current.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

function MenuItem({
  title,
  hint,
  disabled,
  danger,
  primary,
  onClick,
}: {
  title: string;
  hint: string;
  disabled?: boolean;
  danger?: boolean;
  /** Emphasize the main takeaway action (usually stick write). */
  primary?: boolean;
  onClick?: () => void;
}) {
  const className = [
    "menu-item",
    danger ? "danger" : "",
    primary ? "is-primary" : "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <button
      type="button"
      role="menuitem"
      className={className}
      disabled={disabled || !onClick}
      onClick={onClick}
    >
      <strong>{title}</strong>
      <span>{hint}</span>
    </button>
  );
}

function MenuGroup({ label }: { label: string }) {
  return (
    <p className="menu-group" role="presentation">
      {label}
    </p>
  );
}

export function SetEnergyMenu({
  busy,
  busyHint,
  stickReady,
  tagsReady = true,
  tagsProgress,
  fileCount,
  missingCount,
  knownCount,
  className,
  ariaLabel,
  onChooseStick,
  onReadTags,
  onMeasureMissing,
  onMeasureAll,
  onWrite,
}: {
  busy?: boolean;
  /** Replaces the generic “Energy…” tip while this playlist is in the queue. */
  busyHint?: string;
  stickReady: boolean;
  /** False while ID3 energy is still being read from the files. */
  tagsReady?: boolean;
  /** Unique files already opened while tagsReady is false. */
  tagsProgress?: { done: number; total: number } | null;
  fileCount: number;
  missingCount: number;
  knownCount: number;
  className?: string;
  ariaLabel?: string;
  /** Existing stick picker. Shown only when the stick itself is missing. */
  onChooseStick?: () => void;
  onReadTags: () => void;
  onMeasureMissing: () => void;
  onMeasureAll: () => void;
  onWrite: () => void;
}) {
  const { t } = useI18n();
  const gate = energyMenuGate({ stickReady, fileCount, tagsReady });
  const locked = Boolean(busy);
  const loadingText =
    tagsProgress && tagsProgress.total > 0
      ? t("builder.energy.menu.loadingProgress", tagsProgress)
      : t("builder.energy.menu.loading");
  return (
    <Tip
      text={
        locked
          ? (busyHint ?? t("builder.tool.energyBusy"))
          : tagsReady === false
            ? loadingText
            : fileCount > 0
              ? t("builder.energy.coverageAria", { known: knownCount, total: fileCount })
              : t("builder.tool.energyTip")
      }
      disabled={locked}
    >
    <Menu
      className={["set-tool-icon", className].filter(Boolean).join(" ")}
      label={<ActionIcon name="energy" />}
      ariaLabel={ariaLabel ?? t("builder.tool.energy")}
      disabled={locked}
    >
      {gate === "stick" ? (
        <>
          <p className="menu-prereq" role="presentation">
            {t("builder.energy.noStick")}
          </p>
          {onChooseStick ? (
            <button
              type="button"
              role="menuitem"
              className="menu-item"
              onClick={onChooseStick}
            >
              <strong>{t("library.stick.choose")}</strong>
            </button>
          ) : null}
        </>
      ) : gate === "files" ? (
        <p className="menu-prereq" role="presentation">
          {t("builder.energy.noFile")}
        </p>
      ) : gate === "loading" ? (
        <p className="menu-prereq" role="presentation">
          {loadingText}
        </p>
      ) : (
        <>
          <MenuItem
            title={t("builder.energy.menu.read")}
            hint={t("builder.energy.menu.readHint", { count: fileCount })}
            disabled={fileCount === 0}
            onClick={onReadTags}
          />
          <MenuItem
            title={t("builder.energy.menu.missing")}
            hint={t("builder.energy.menu.missingHint", { count: missingCount })}
            disabled={missingCount === 0}
            onClick={onMeasureMissing}
          />
          <MenuItem
            title={t("builder.energy.menu.all")}
            hint={t("builder.energy.menu.allHint", { count: fileCount })}
            disabled={fileCount === 0}
            onClick={onMeasureAll}
          />
          <MenuItem
            title={t("builder.energy.menu.write")}
            hint={t("builder.energy.menu.writeHint", { count: knownCount })}
            disabled={knownCount === 0}
            onClick={onWrite}
          />
        </>
      )}
    </Menu>
    </Tip>
  );
}

export function SetMagicCueMenu({
  busy,
  busyHint,
  stickReady,
  cuesReady = true,
  cuesProgress,
  fileCount,
  missingCount,
  className,
  ariaLabel,
  onChooseStick,
  onRead,
  onMissingMix,
  onMissingOut,
  onAllMix,
  onAllOut,
}: {
  busy?: boolean;
  busyHint?: string;
  stickReady: boolean;
  /** False while hot cues are still being read from the stick. */
  cuesReady?: boolean;
  /** Unique files already opened while cuesReady is false. */
  cuesProgress?: { done: number; total: number } | null;
  fileCount: number;
  missingCount: number;
  className?: string;
  ariaLabel?: string;
  onChooseStick?: () => void;
  onRead: () => void;
  onMissingMix: () => void;
  onMissingOut: () => void;
  onAllMix: () => void;
  onAllOut: () => void;
}) {
  const { t } = useI18n();
  const gate = energyMenuGate({ stickReady, fileCount, tagsReady: cuesReady });
  const locked = Boolean(busy);
  const loadingText =
    cuesProgress && cuesProgress.total > 0
      ? t("library.stick.magicLoadingProgress", cuesProgress)
      : t("library.stick.magicLoading");
  return (
    <Tip
      text={
        locked
          ? (busyHint ?? t("library.stick.magicBusy"))
          : cuesReady === false
            ? loadingText
            : fileCount > 0
              ? t("library.stick.magicCoverageAria", {
                  known: Math.max(0, fileCount - missingCount),
                  total: fileCount,
                })
              : t("library.stick.magicTip")
      }
      disabled={locked}
    >
      <Menu
        className={["set-tool-icon", className].filter(Boolean).join(" ")}
        label={<ActionIcon name="cue" />}
        ariaLabel={ariaLabel ?? t("library.stick.magic")}
        disabled={locked}
      >
        {gate === "stick" ? (
          <>
            <p className="menu-prereq" role="presentation">
              {t("library.stick.magicNoStick")}
            </p>
            {onChooseStick ? (
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={onChooseStick}
              >
                <strong>{t("library.stick.choose")}</strong>
              </button>
            ) : null}
          </>
        ) : gate === "files" ? (
          <p className="menu-prereq" role="presentation">
            {t("library.stick.magicNoFile")}
          </p>
        ) : gate === "loading" ? (
          <p className="menu-prereq" role="presentation">
            {loadingText}
          </p>
        ) : (
          <>
            <MenuItem
              title={t("library.stick.magicRead")}
              hint={t("library.stick.magicReadHint", { count: fileCount })}
              disabled={fileCount === 0}
              onClick={onRead}
            />
            <MenuItem
              title={t("library.stick.magicMissingMix")}
              hint={t("library.stick.magicMissingMixHint", { count: missingCount })}
              disabled={missingCount === 0}
              onClick={onMissingMix}
            />
            <MenuItem
              title={t("library.stick.magicMissingOut")}
              hint={t("library.stick.magicMissingOutHint", { count: missingCount })}
              disabled={missingCount === 0}
              onClick={onMissingOut}
            />
            <MenuItem
              title={t("library.stick.magicAllMix")}
              hint={t("library.stick.magicAllMixHint", { count: fileCount })}
              disabled={fileCount === 0}
              onClick={onAllMix}
            />
            <MenuItem
              title={t("library.stick.magicAllOut")}
              hint={t("library.stick.magicAllOutHint", { count: fileCount })}
              disabled={fileCount === 0}
              onClick={onAllOut}
            />
          </>
        )}
      </Menu>
    </Tip>
  );
}

/** Per-track control: measure the file again, or set the level by hand. */
export function TrackEnergyMenu({
  name,
  busy,
  level,
  onMeasure,
  onSetLevel,
}: {
  name: string;
  busy?: boolean;
  level?: number;
  onMeasure: () => void;
  onSetLevel: (level: number) => void;
}) {
  const { t } = useI18n();
  return (
    <Tip text={t("builder.row.energyRedoTip")}>
      <Menu
        className="track-energy has-meter"
        plain
        label={<EnergyMeter level={level} busy={busy} name={name} />}
        ariaLabel={
          level != null
            ? t("builder.energy.meterAria", { level, name })
            : t("builder.energy.meterUnknown")
        }
      >
        <MenuItem
          title={t("builder.row.energyMenu.measure")}
          hint={t("builder.row.energyRedoTip")}
          disabled={busy}
          onClick={onMeasure}
        />
        <MenuGroup label={t("builder.row.energyMenu.set")} />
        <div
          className="energy-level-pick"
          role="group"
          aria-label={t("builder.row.energyMenu.set")}
        >
          {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={level === value}
              aria-label={t("builder.row.energy", { level: value })}
              onClick={() => onSetLevel(value)}
            >
              {value}
            </button>
          ))}
        </div>
      </Menu>
    </Tip>
  );
}

export function SetSortMenu({
  disabled,
  onSort,
  pinnedCount = 0,
}: {
  disabled?: boolean;
  onSort: (technique: SetSortTechnique) => void;
  /** Mid-pins in the performance (opener/closer excluded). Gates “pins only”. */
  pinnedCount?: number;
}) {
  const { t } = useI18n();
  return (
    <Tip text={t("builder.tool.sortTip")} disabled={disabled}>
      <Menu
        className="sort-menu"
        label={
          <>
            {t("builder.tool.sort")} <span aria-hidden="true">▾</span>
          </>
        }
        disabled={disabled}
      >
        {SET_SORTS.map((id) => {
          const pinsOnly = id === "perfectPins";
          const needsPins = pinsOnly && pinnedCount < 2;
          return (
            <MenuItem
              key={id}
              title={t(`builder.sort.${id}`)}
              hint={
                needsPins
                  ? t("builder.sort.perfectPinsNeed")
                  : t(`builder.sort.${id}Hint`)
              }
              disabled={disabled || needsPins}
              onClick={() => onSort(id)}
            />
          );
        })}
      </Menu>
    </Tip>
  );
}

export type ReshuffleSource = "different" | "playlist" | "collection" | "history";

export type PoolOffer =
  | { ready: true; count: number; fromStick?: boolean }
  | { ready: false; reason: "missing" | "small" };

/** Andere Songs: pick which already-loaded pool rebuilds the set. */
export function SetReshuffleMenu({
  different,
  playlist,
  collection,
  history,
  onPick,
}: {
  different: PoolOffer;
  playlist: PoolOffer;
  collection: PoolOffer;
  history: PoolOffer;
  onPick: (source: ReshuffleSource) => void;
}) {
  const { t } = useI18n();

  function hint(
    offer: PoolOffer,
    readyKey: MessageKey,
    missingKey: MessageKey,
    smallKey: MessageKey,
  ) {
    if (!offer.ready) return t(offer.reason === "small" ? smallKey : missingKey);
    return t(readyKey, { count: offer.count });
  }

  const differentHint = !different.ready
    ? t(
        different.reason === "small"
          ? "builder.pool.differentSmall"
          : "builder.pool.differentMissing",
      )
    : t(
        different.fromStick
          ? "builder.pool.differentStickHint"
          : "builder.pool.differentHint",
        { count: different.count },
      );

  const rows: Array<{
    id: ReshuffleSource;
    title: string;
    hint: string;
    offer: PoolOffer;
  }> = [
    {
      id: "different",
      title: t("builder.pool.different"),
      hint: differentHint,
      offer: different,
    },
    {
      id: "playlist",
      title: t("builder.pool.playlist"),
      hint: hint(
        playlist,
        "builder.pool.playlistHint",
        "builder.pool.playlistMissing",
        "builder.pool.playlistSmall",
      ),
      offer: playlist,
    },
    {
      id: "collection",
      title: t("builder.pool.collection"),
      hint: hint(
        collection,
        "builder.pool.collectionHint",
        "builder.pool.collectionMissing",
        "builder.pool.collectionSmall",
      ),
      offer: collection,
    },
    {
      id: "history",
      title: t("builder.pool.history"),
      hint: hint(
        history,
        "builder.pool.historyHint",
        "builder.pool.historyMissing",
        "builder.pool.historySmall",
      ),
      offer: history,
    },
  ];

  const anyReady = rows.some((row) => row.offer.ready);

  return (
    <Tip
      text={
        anyReady
          ? t("builder.tool.reshuffleMenuTip")
          : t("builder.tool.reshuffleDisabledTip")
      }
      disabled={!anyReady}
    >
      <Menu
        className="reshuffle-menu"
        label={
          <>
            {t("builder.tool.reshuffle")} <span aria-hidden="true">▾</span>
          </>
        }
        ariaLabel={t("builder.tool.reshuffle")}
      >
        {rows.map((row) => (
          <MenuItem
            key={row.id}
            title={row.title}
            hint={row.hint}
            disabled={!row.offer.ready}
            onClick={row.offer.ready ? () => onPick(row.id) : undefined}
          />
        ))}
      </Menu>
    </Tip>
  );
}

type ToolsProps = {
  /** Rows of set-wide edit actions (order / length / enrich). */
  children?: ReactNode;
  /** Far-right actions (e.g. reset). */
  trailing?: ReactNode;
};

/** "Set bearbeiten": labeled rows for order, length, and enrich actions. */
export function SetTools({ children, trailing }: ToolsProps) {
  const { t } = useI18n();
  return (
    <div className="set-tools" role="group" aria-label={t("library.tools.label")}>
      <span className="set-tools-label">{t("library.tools.label")}</span>
      <div className="set-tools-body">
        {children}
        {trailing}
      </div>
    </div>
  );
}

type MatchLinksProps = {
  canMatch: boolean;
  matchingLinks?: boolean;
  onMatchLinks?: () => void;
};

/** Spotify match — lives in the Anreichern row. */
export function SetMatchLinksButton({
  canMatch,
  matchingLinks,
  onMatchLinks,
}: MatchLinksProps) {
  const { t } = useI18n();
  return (
    <Tip disabled={!canMatch} text={t("library.tools.matchTip")}>
      <button
        type="button"
        className="btn ghost set-tool-icon"
        onClick={onMatchLinks}
        disabled={!canMatch || matchingLinks}
        aria-label={t("library.tools.matchLinks")}
        aria-busy={matchingLinks || undefined}
      >
        <ActionIcon name="spotify" />
      </button>
    </Tip>
  );
}

type MenusProps = {
  canExport: boolean;
  onSaveSet?: () => void;
  onExportPdf?: () => void;
  onExportM3u?: () => void;
  onExportRekordbox?: () => void;
  onWriteStick?: () => void;
  onSyncStick?: () => void;
  onCopyText?: () => void;
};

/** Export actions tucked into a menu at the top right. */
export function SetMenus({
  canExport,
  onSaveSet,
  onExportPdf,
  onExportM3u,
  onExportRekordbox,
  onWriteStick,
  onSyncStick,
  onCopyText,
}: MenusProps) {
  const { t } = useI18n();
  return (
    <div className="set-menus">
      <Menu label={<>{t("library.menu.take")} <span aria-hidden="true">▾</span></>} primary disabled={!canExport}>
        <MenuGroup label={t("library.menu.groupHere")} />
        <MenuItem
          title={t("library.menu.saveSet")}
          hint={t("library.menu.saveSetHint")}
          disabled={!canExport}
          onClick={onSaveSet}
        />
        <MenuGroup label={t("library.menu.groupPlayer")} />
        <MenuItem
          title={t("library.menu.stick")}
          hint={t("library.menu.stickHint")}
          primary
          disabled={!canExport}
          onClick={onWriteStick}
        />
        <MenuItem
          title={t("library.menu.sync")}
          hint={t("library.menu.syncHint")}
          disabled={!canExport}
          onClick={onSyncStick}
        />
        <MenuGroup label={t("library.menu.groupBooth")} />
        <MenuItem
          title={t("library.menu.pdf")}
          hint={t("library.menu.pdfHint")}
          disabled={!canExport}
          onClick={onExportPdf}
        />
        <MenuItem
          title={t("library.menu.copyText")}
          hint={t("library.menu.copyTextHint")}
          disabled={!canExport}
          onClick={onCopyText}
        />
        <MenuGroup label={t("library.menu.groupDesk")} />
        <MenuItem
          title={t("library.menu.rekordbox")}
          hint={t("library.menu.rekordboxHint")}
          disabled={!canExport}
          onClick={onExportRekordbox}
        />
        <MenuItem
          title={t("library.menu.m3u")}
          hint={t("library.menu.m3uHint")}
          disabled={!canExport}
          onClick={onExportM3u}
        />
      </Menu>
    </div>
  );
}
