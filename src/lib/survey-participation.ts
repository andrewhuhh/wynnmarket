const SURVEY_COOKIE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

function cookieSafeId(campaignId: string): string {
  return campaignId.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function completedCookieName(campaignId: string): string {
  return `wm_survey_${cookieSafeId(campaignId)}_completed`;
}

function dismissedUntilCookieName(campaignId: string): string {
  return `wm_survey_${cookieSafeId(campaignId)}_dismissed_until`;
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

function writeCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === "undefined") {
    return;
  }

  document.cookie = [
    `${name}=${encodeURIComponent(value)}`,
    "path=/",
    `max-age=${maxAgeSeconds}`,
    "SameSite=Lax",
  ].join("; ");
}

function hasActiveDismissalCooldown(campaignId: string): boolean {
  const dismissedUntil = readCookie(dismissedUntilCookieName(campaignId));
  if (!dismissedUntil) {
    return false;
  }

  const dismissedUntilTime = Date.parse(dismissedUntil);
  return Number.isFinite(dismissedUntilTime) && dismissedUntilTime > Date.now();
}

export function hasSurveyCampaignCompletion(campaignId: string): boolean {
  return readCookie(completedCookieName(campaignId)) !== null;
}

export function hasSurveyCampaignSuppression(campaignId: string): boolean {
  return hasSurveyCampaignCompletion(campaignId) || hasActiveDismissalCooldown(campaignId);
}

export function setSurveyCampaignCompleted(
  campaignId: string,
  value = "completed"
): void {
  writeCookie(completedCookieName(campaignId), value, SURVEY_COOKIE_MAX_AGE_SECONDS);
}

export function setSurveyCampaignDismissalCooldown(
  campaignId: string,
  cooldownDays: number
): void {
  const maxAgeSeconds = cooldownDays * 24 * 60 * 60;
  const dismissedUntil = new Date(Date.now() + maxAgeSeconds * 1000).toISOString();

  writeCookie(dismissedUntilCookieName(campaignId), dismissedUntil, maxAgeSeconds);
}
