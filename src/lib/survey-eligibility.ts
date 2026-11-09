"use client";

import { useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";

const SESSION_KEY = "wm_survey_engagement_v1";
const VISIT_COUNT_COOKIE_NAME = "wm_survey_visit_count";
const VISIT_RECORDED_SESSION_KEY = "wm_survey_visit_recorded_v1";
const VISIT_COUNT_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
const MIN_DELAY_MS = 30_000;
const ACTIVE_BROWSING_MS = 90_000;

type SurveyEngagementState = {
  startedAt: number;
  lastObservedAt: number;
  activeMs: number;
  visitCount: number;
  lastItemPath: string | null;
  itemViews: number;
  searches: number;
  saves: number;
  filterChanges: number;
  sortChanges: number;
  navigationClicks: number;
};

export type SurveyTriggerReason =
  | "saved_item"
  | "two_searches"
  | "two_item_views"
  | "filter_or_sort"
  | "active_browsing";

type AnalyticsEventDetail = {
  event?: string;
};

const subscribers = new Set<(state: SurveyEngagementState) => void>();
let analyticsListenerInstalled = false;
let activeTimerId: number | null = null;
let lastActiveTick = Date.now();

function installEngagementTracking(): void {
  if (!analyticsListenerInstalled) {
    window.addEventListener("wynnmarket:analytics-event", handleAnalyticsEvent);
    analyticsListenerInstalled = true;
  }

  if (activeTimerId === null) {
    lastActiveTick = Date.now();
    activeTimerId = window.setInterval(trackActiveTime, 1_000);
  }
}

function uninstallEngagementTrackingIfIdle(): void {
  if (subscribers.size > 0) {
    return;
  }

  if (analyticsListenerInstalled) {
    window.removeEventListener("wynnmarket:analytics-event", handleAnalyticsEvent);
    analyticsListenerInstalled = false;
  }

  if (activeTimerId !== null) {
    window.clearInterval(activeTimerId);
    activeTimerId = null;
  }
}

function readCookie(name: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }

  const match = document.cookie
    .split("; ")
    .find((entry) => entry.startsWith(`${name}=`));

  if (!match) {
    return null;
  }

  return decodeURIComponent(match.slice(name.length + 1));
}

function writeCookie(name: string, value: string): void {
  if (typeof document === "undefined") {
    return;
  }

  document.cookie = [
    `${name}=${encodeURIComponent(value)}`,
    "path=/",
    `max-age=${VISIT_COUNT_COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
  ].join("; ");
}

function ensureVisitCount(): number {
  if (typeof window === "undefined") {
    return 1;
  }

  const storedVisitCount = Number.parseInt(readCookie(VISIT_COUNT_COOKIE_NAME) ?? "0", 10);
  let visitCount =
    Number.isFinite(storedVisitCount) && storedVisitCount > 0 ? storedVisitCount : 0;

  if (window.sessionStorage.getItem(VISIT_RECORDED_SESSION_KEY) !== "1") {
    visitCount += 1;
    writeCookie(VISIT_COUNT_COOKIE_NAME, String(visitCount));
    window.sessionStorage.setItem(VISIT_RECORDED_SESSION_KEY, "1");
  }

  return visitCount;
}

function isBrowserWindowActive(): boolean {
  if (typeof document === "undefined") {
    return false;
  }

  return document.visibilityState === "visible" && document.hasFocus();
}

function createInitialState(now = Date.now()): SurveyEngagementState {
  return {
    startedAt: now,
    lastObservedAt: now,
    activeMs: 0,
    visitCount: ensureVisitCount(),
    lastItemPath: null,
    itemViews: 0,
    searches: 0,
    saves: 0,
    filterChanges: 0,
    sortChanges: 0,
    navigationClicks: 0,
  };
}

function readState(): SurveyEngagementState {
  if (typeof window === "undefined") {
    return createInitialState();
  }

  try {
    const stored = window.sessionStorage.getItem(SESSION_KEY);
    if (!stored) {
      return createInitialState();
    }

    const parsed = JSON.parse(stored) as Partial<SurveyEngagementState>;
    return {
      ...createInitialState(),
      ...parsed,
      startedAt: typeof parsed.startedAt === "number" ? parsed.startedAt : Date.now(),
      lastObservedAt:
        typeof parsed.lastObservedAt === "number" ? parsed.lastObservedAt : Date.now(),
      activeMs: typeof parsed.activeMs === "number" ? parsed.activeMs : 0,
      visitCount: typeof parsed.visitCount === "number" ? parsed.visitCount : ensureVisitCount(),
    };
  } catch {
    return createInitialState();
  }
}

function writeState(state: SurveyEngagementState): void {
  if (typeof window === "undefined") {
    return;
  }

  window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(state));
}

function publishState(state: SurveyEngagementState): void {
  subscribers.forEach((subscriber) => subscriber(state));
}

function updateState(
  updater: (current: SurveyEngagementState) => SurveyEngagementState
): SurveyEngagementState {
  const current = readState();
  const next = updater(current);

  if (next === current) {
    return current;
  }

  writeState(next);
  publishState(next);
  return next;
}

function handleAnalyticsEvent(event: Event) {
  const detail = (event as CustomEvent<AnalyticsEventDetail>).detail;

  updateState((current) => {
    switch (detail?.event) {
      case "market_search_submitted":
        return { ...current, searches: current.searches + 1 };
      case "saved_item_toggled":
        return { ...current, saves: current.saves + 1 };
      case "market_filters_changed":
      case "market_filters_cleared":
        return { ...current, filterChanges: current.filterChanges + 1 };
      case "market_sort_changed":
        return { ...current, sortChanges: current.sortChanges + 1 };
      case "navigation_clicked":
      case "item_suggestion_selected":
        return { ...current, navigationClicks: current.navigationClicks + 1 };
      default:
        return current;
    }
  });
}

function trackActiveTime(): void {
  const now = Date.now();
  const elapsedSinceLastTick = Math.max(0, now - lastActiveTick);
  lastActiveTick = now;

  if (!isBrowserWindowActive()) {
    updateState((current) => ({
      ...current,
      lastObservedAt: now,
    }));
    return;
  }

  updateState((current) => ({
    ...current,
    lastObservedAt: now,
    activeMs: current.activeMs + elapsedSinceLastTick,
  }));
}

function classifyPathname(pathname: string): string {
  if (pathname === "/") return "market";
  if (pathname.startsWith("/items/")) return "item";
  if (pathname.startsWith("/saved")) return "saved";
  if (pathname.startsWith("/lootpools")) return "lootpools";
  if (pathname.startsWith("/raidpools")) return "raidpools";
  if (pathname.startsWith("/developers")) return "developers";
  if (pathname.startsWith("/wynnbuilder")) return "wynnbuilder";
  return "other";
}

function getTriggerReason(state: SurveyEngagementState): SurveyTriggerReason | null {
  if (state.visitCount <= 1 || state.activeMs < MIN_DELAY_MS) {
    return null;
  }

  if (state.saves >= 1) return "saved_item";
  if (state.searches >= 2) return "two_searches";
  if (state.itemViews >= 2) return "two_item_views";
  if (state.filterChanges + state.sortChanges >= 1) return "filter_or_sort";
  if (state.activeMs >= ACTIVE_BROWSING_MS) return "active_browsing";
  return null;
}

function shouldIgnoreCurrentMoment(): boolean {
  if (typeof document === "undefined") {
    return false;
  }

  const activeElement = document.activeElement;
  const isTyping =
    activeElement instanceof HTMLInputElement ||
    activeElement instanceof HTMLTextAreaElement ||
    activeElement instanceof HTMLSelectElement;

  if (isTyping) {
    return true;
  }

  return Boolean(
    document.querySelector('[role="dialog"], [data-state="open"][data-vaul-drawer]')
  );
}

export function useSurveyEligibility() {
  const pathname = usePathname() ?? "/";
  const [state, setState] = useState<SurveyEngagementState>(() => readState());

  useEffect(() => {
    const subscriber = (nextState: SurveyEngagementState) => setState(nextState);
    subscribers.add(subscriber);
    installEngagementTracking();

    return () => {
      subscribers.delete(subscriber);
      uninstallEngagementTrackingIfIdle();
    };
  }, []);

  useEffect(() => {
    updateState((current) => {
      if (!pathname.startsWith("/items/") || current.lastItemPath === pathname) {
        return current;
      }

      return {
        ...current,
        lastItemPath: pathname,
        itemViews: current.itemViews + 1,
      };
    });
  }, [pathname]);

  const triggerReason = getTriggerReason(state);
  const blockedByCurrentMoment = shouldIgnoreCurrentMoment();

  return useMemo(
    () => ({
      eligible: triggerReason !== null && !blockedByCurrentMoment,
      triggerReason,
      trackingProperties: {
        pathname,
        page_type: classifyPathname(pathname),
        trigger_reason: triggerReason,
        session_age_seconds: Math.round(
          Math.max(0, state.lastObservedAt - state.startedAt) / 1000
        ),
        active_session_seconds: Math.round(state.activeMs / 1000),
        survey_visit_count: state.visitCount,
        browser_window_active: isBrowserWindowActive(),
        item_views: state.itemViews,
        searches: state.searches,
        saved_toggles: state.saves,
        filter_changes: state.filterChanges,
        sort_changes: state.sortChanges,
        navigation_clicks: state.navigationClicks,
      },
    }),
    [blockedByCurrentMoment, pathname, state, triggerReason]
  );
}
