"use client";

const OAUTH_QUERY_PARAMS = [
  "code",
  "error",
  "error_code",
  "error_description",
];

const OAUTH_HASH_PARAMS = [
  "access_token",
  "expires_at",
  "expires_in",
  "provider_refresh_token",
  "provider_token",
  "refresh_token",
  "token_type",
  "type",
];

function hashHasOAuthParams(hash: string) {
  if (!hash) return false;

  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  return OAUTH_HASH_PARAMS.some((param) => params.has(param));
}

export function getAuthRedirectState(location: Location = window.location) {
  const url = new URL(location.href);
  const hasAuthCode = url.searchParams.has("code");
  const hasOAuthQueryParams = OAUTH_QUERY_PARAMS.some((param) => url.searchParams.has(param));
  const hasOAuthHashParams = hashHasOAuthParams(url.hash);

  return {
    hasAuthCode,
    hasOAuthQueryParams,
    hasOAuthHashParams,
    hasOAuthParams: hasOAuthQueryParams || hasOAuthHashParams,
  };
}

export function getCleanAuthRedirectUrl(
  location: Location = window.location,
  options: { includeCode?: boolean } = {}
) {
  const { includeCode = true } = options;
  const url = new URL(location.href);

  for (const param of OAUTH_QUERY_PARAMS) {
    if (param === "code" && !includeCode) {
      continue;
    }

    url.searchParams.delete(param);
  }

  if (hashHasOAuthParams(url.hash)) {
    url.hash = "";
  }

  return url.toString();
}

export function replaceAuthRedirectHistory(
  location: Location = window.location,
  options: { includeCode?: boolean } = {}
) {
  const cleanUrl = getCleanAuthRedirectUrl(location, options);

  if (cleanUrl !== location.href) {
    window.history.replaceState(window.history.state, "", cleanUrl);
  }
}

/** Starts a sign-in on the platform that comes back to the page the person is on. */
export function getPlatformSignInUrl(options: { choosePlayer?: boolean } = {}) {
  const page = new URL(getCleanAuthRedirectUrl());
  const params = new URLSearchParams({ return_to: `${page.pathname}${page.search}${page.hash}` });
  if (options.choosePlayer) params.set("choose_player", "1");
  return `/api/platform/sign-in?${params}`;
}
