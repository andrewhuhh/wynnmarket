"use client";

/** Starts a sign-in on the platform that comes back to the page the person is on. */
export function getPlatformSignInUrl(options: { choosePlayer?: boolean; findOldAccount?: boolean } = {}) {
  const { pathname, search, hash } = window.location;
  const params = new URLSearchParams({ return_to: `${pathname}${search}${hash}` });
  if (options.choosePlayer) params.set("choose_player", "1");
  if (options.findOldAccount) params.set("find_old_account", "1");
  return `/api/platform/sign-in?${params}`;
}
