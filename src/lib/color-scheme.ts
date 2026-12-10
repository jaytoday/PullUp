// Query-parameter color scheme selection for PullUp.
// The schemes themselves come from the astryx-themes package.
import { colorSchemes, getColorScheme, type ColorScheme } from "astryx-themes/schemes";

/** The default Astryx color scheme for PullUp when no `?scheme=` query parameter is set. */
export const DEFAULT_COLOR_SCHEME_ID = "lagoon";

export type PageMode = "dark" | "light";

export interface SchemeSelection {
  /** The active scheme id applied to `data-astryx-scheme`. */
  schemeId: string;
  mode: PageMode;
}

/** Light schemes need the light page mode so browser controls and adaptive tokens match. */
export function pageModeFor(scheme: ColorScheme | undefined, modeOverride?: string | null): PageMode {
  const normalized = modeOverride?.trim().toLowerCase();
  if (normalized === "light" || normalized === "dark") return normalized;
  return scheme?.mode === "light" ? "light" : "dark";
}

/** Resolves `?scheme=` and optional `?mode=` query parameters into a valid scheme and page mode. */
export function resolveSchemeSelection(
  schemeParam: string | null | undefined,
  modeParam?: string | null,
): SchemeSelection {
  const raw = schemeParam?.trim().toLowerCase() ?? "";
  const scheme = (raw ? getColorScheme(raw) : undefined) ?? getColorScheme(DEFAULT_COLOR_SCHEME_ID);
  return {
    schemeId: scheme ? scheme.id : DEFAULT_COLOR_SCHEME_ID,
    mode: pageModeFor(scheme, modeParam),
  };
}

/** Sets the root document attributes that astryx-themes/schemes.css and the page mode read. */
export function applySchemeToDocument(schemeId: string, mode: PageMode): void {
  const root = document.documentElement;
  root.setAttribute("data-astryx-scheme", schemeId);
  root.setAttribute("data-theme", mode);
  root.style.colorScheme = mode;
}

/**
 * Runs in the page head before the first paint so `?scheme=` shows with no
 * flash of the default colors. It must stay self-contained (no imports).
 */
export const COLOR_SCHEME_INIT_SCRIPT = `(function(){try{var p=new URLSearchParams(window.location.search);var raw=(p.get("scheme")||"").trim().toLowerCase();var modeParam=(p.get("mode")||"").trim().toLowerCase();var known=${JSON.stringify(
  colorSchemes.map((s) => s.id),
)};var light=${JSON.stringify(
  colorSchemes.filter((s) => s.mode === "light").map((s) => s.id),
)};var def=${JSON.stringify(
  DEFAULT_COLOR_SCHEME_ID,
)};var id=raw&&known.indexOf(raw)>=0?raw:def;var m=modeParam==="light"||modeParam==="dark"?modeParam:(light.indexOf(id)>=0?"light":"dark");var r=document.documentElement;r.setAttribute("data-astryx-scheme",id);r.setAttribute("data-theme",m);r.style.colorScheme=m;}catch(e){}})();`;
