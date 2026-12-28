"use client";

type AnalyticsProperties = Record<string, string | number | boolean | null | undefined>;

export function trackEvent(event: string, properties?: AnalyticsProperties) {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent("wynnmarket:analytics-event", {
      detail: { event, properties: properties ?? {} },
    })
  );
}
