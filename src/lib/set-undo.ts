/**
 * Session undo banners. They are not persisted: a reload shows none.
 * Several banners may stand together; each one undoes its own last action.
 */

export type SetUndoBanner = "replace" | "automation" | "sort" | "trim";

export type SetUndoBannerFlags = {
  replace: boolean;
  automation: boolean;
  sort: boolean;
  trim: boolean;
};

/** Visible banners in the same order as the set builder. */
export function stackedSetUndoBanners(flags: SetUndoBannerFlags): SetUndoBanner[] {
  const banners: SetUndoBanner[] = [];
  if (flags.replace) banners.push("replace");
  if (flags.automation) banners.push("automation");
  if (flags.sort) banners.push("sort");
  if (flags.trim) banners.push("trim");
  return banners;
}

/** After a reload the draft stays; undo banners do not. */
export function undoBannersAfterReload(): SetUndoBanner[] {
  return stackedSetUndoBanners({
    replace: false,
    automation: false,
    sort: false,
    trim: false,
  });
}
