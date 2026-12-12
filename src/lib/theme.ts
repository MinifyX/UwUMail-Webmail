import { applyAppearance, resolveAppearance } from "@uwusuite/design";
import { useEffect, useSyncExternalStore } from "react";
import { useSettings } from "@/state/settings";

const darkQuery = "(prefers-color-scheme: dark)";
const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (callback) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", callback);
      return () => media.removeEventListener("change", callback);
    },
    () => window.matchMedia(query).matches,
  );
}

export function useResolvedTheme(): "light" | "dark" {
  const setting = useSettings((s) => s.theme);
  const systemDark = useMediaQuery(darkQuery);
  if (setting === "system") return systemDark ? "dark" : "light";
  return setting;
}

export function useResolvedMotion(): "full" | "reduced" {
  const setting = useSettings((s) => s.motion);
  const systemReduced = useMediaQuery(reducedMotionQuery);
  if (setting === "system") return systemReduced ? "reduced" : "full";
  return setting === "on" ? "full" : "reduced";
}

/** The stored appearance onto <html>, outside React: before the first paint (main.tsx). */
export function applyStoredAppearance() {
  const { theme, motion, accent } = useSettings.getState();
  applyAppearance(resolveAppearance({ theme, motion, accent, contrast: "normal" }));
}

/** Mirrors the resolved theme, motion and accent onto <html data-theme data-motion data-accent>. */
export function useApplyTheme() {
  const theme = useResolvedTheme();
  const motion = useResolvedMotion();
  const accent = useSettings((s) => s.accent);
  useEffect(() => {
    applyAppearance({ theme, motion, accent, contrast: "normal" });
  }, [theme, motion, accent]);
}
