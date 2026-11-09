const SURVEY_COOKIE_NAME = "wm_usefulness_survey";
const DISMISSED_UNTIL_COOKIE_NAME = "wm_usefulness_survey_dismissed_until";
const SURVEY_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
const DISMISS_COOLDOWN_DAYS = 14;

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

export function hasUsefulnessSurveyCookie(): boolean {
  return readCookie(SURVEY_COOKIE_NAME) !== null;
}

function hasActiveDismissalCooldown(): boolean {
  const dismissedUntil = readCookie(DISMISSED_UNTIL_COOKIE_NAME);
  if (!dismissedUntil) {
    return false;
  }

  const dismissedUntilTime = Date.parse(dismissedUntil);
  return Number.isFinite(dismissedUntilTime) && dismissedUntilTime > Date.now();
}

export function hasUsefulnessSurveySuppression(): boolean {
  return hasUsefulnessSurveyCookie() || hasActiveDismissalCooldown();
}

export function setUsefulnessSurveyCookie(value: "dismissed" | `rated-${1 | 2 | 3 | 4 | 5}`): void {
  if (typeof document === "undefined") {
    return;
  }

  document.cookie = [
    `${SURVEY_COOKIE_NAME}=${encodeURIComponent(value)}`,
    "path=/",
    `max-age=${SURVEY_COOKIE_MAX_AGE_SECONDS}`,
    "SameSite=Lax",
  ].join("; ");
}

export function setUsefulnessSurveyDismissalCooldown(): void {
  if (typeof document === "undefined") {
    return;
  }

  const dismissedUntil = new Date(
    Date.now() + DISMISS_COOLDOWN_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  document.cookie = [
    `${DISMISSED_UNTIL_COOKIE_NAME}=${encodeURIComponent(dismissedUntil)}`,
    "path=/",
    `max-age=${DISMISS_COOLDOWN_DAYS * 24 * 60 * 60}`,
    "SameSite=Lax",
  ].join("; ");
}
