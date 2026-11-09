"use client";

import { useEffect, useState } from "react";
import posthog from "posthog-js";

// Subscribes to PostHog feature flags and reports the assigned variant for
// the given flag key (e.g. "control" / "test" for experiments, true for
// boolean flags). Returns undefined until flags load or when PostHog isn't
// configured, so control is always the safe default.
export function useFeatureFlagVariant(
  flagKey: string
): string | boolean | undefined {
  const [variant, setVariant] = useState<string | boolean | undefined>(undefined);

  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN) {
      return;
    }
    return posthog.onFeatureFlags(() => {
      setVariant(posthog.getFeatureFlag(flagKey));
    });
  }, [flagKey]);

  return variant;
}
