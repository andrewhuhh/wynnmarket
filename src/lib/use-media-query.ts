"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Hydration-safe media query hook.
 * Server and the client's first paint both use `defaultValue`; the real
 * match result is applied after mount via useSyncExternalStore.
 */
export function useMediaQuery(query: string, defaultValue = false) {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const mediaQueryList = window.matchMedia(query);
      mediaQueryList.addEventListener("change", onStoreChange);
      return () => mediaQueryList.removeEventListener("change", onStoreChange);
    },
    [query]
  );

  const getSnapshot = useCallback(() => window.matchMedia(query).matches, [query]);

  const getServerSnapshot = useCallback(() => defaultValue, [defaultValue]);

  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
