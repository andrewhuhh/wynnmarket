const DISCOVERY_COOKIE_NAME = "wm_discovery_survey";
const DISCOVERY_DISMISSED_UNTIL_COOKIE_NAME = "wm_discovery_survey_dismissed_until";
const EXTENDED_SURVEY_COOKIE_NAME = "wm_extended_survey";
const SURVEY_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
const DISCOVERY_DISMISS_COOLDOWN_DAYS = 30;

export const DISCOVERY_SOURCES = ["discord", "google", "ingame", "friend", "other"] as const;

export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number];

export const DISCOVERY_SOURCE_LABELS: Record<DiscoverySource, string> = {
  discord: "Discord",
  google: "Google",
  ingame: "In-game",
  friend: "Friend",
  other: "Other",
};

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
    `max-age=${SURVEY_COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
  ].join("; ");
}

function hasDiscoverySurveyCookie(): boolean {
  return readCookie(DISCOVERY_COOKIE_NAME) !== null;
}

function hasActiveDiscoveryDismissalCooldown(): boolean {
  const dismissedUntil = readCookie(DISCOVERY_DISMISSED_UNTIL_COOKIE_NAME);
  if (!dismissedUntil) {
    return false;
  }

  const dismissedUntilTime = Date.parse(dismissedUntil);
  return Number.isFinite(dismissedUntilTime) && dismissedUntilTime > Date.now();
}

export function hasDiscoverySurveySuppression(): boolean {
  return hasDiscoverySurveyCookie() || hasActiveDiscoveryDismissalCooldown();
}

export function hasExtendedSurveyCookie(): boolean {
  return readCookie(EXTENDED_SURVEY_COOKIE_NAME) !== null;
}

export function setDiscoverySurveyCookie(
  value: "dismissed" | `source-${DiscoverySource}`,
): void {
  writeCookie(DISCOVERY_COOKIE_NAME, value);
}

export function setDiscoverySurveyDismissalCooldown(): void {
  if (typeof document === "undefined") {
    return;
  }

  const dismissedUntil = new Date(
    Date.now() + DISCOVERY_DISMISS_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  document.cookie = [
    `${DISCOVERY_DISMISSED_UNTIL_COOKIE_NAME}=${encodeURIComponent(dismissedUntil)}`,
    "path=/",
    `max-age=${DISCOVERY_DISMISS_COOLDOWN_DAYS * 24 * 60 * 60}`,
    "SameSite=Lax",
  ].join("; ");
}

export function setExtendedSurveyCookie(value: "dismissed" | "completed"): void {
  writeCookie(EXTENDED_SURVEY_COOKIE_NAME, value);
}
