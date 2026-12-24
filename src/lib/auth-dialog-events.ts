export const AUTH_DIALOG_REQUEST_EVENT = "wynnmarket:auth-dialog-request";

export const signInEnabled = process.env.NEXT_PUBLIC_SIGN_IN_ENABLED !== "false";

/** Sign-in through the shared platform instead of Supabase Auth. Off unless it is turned on. */
export const platformSignInEnabled =
  signInEnabled && process.env.NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED === "true";

/** Opens the dialog at connecting an old account instead of at signing in. */
export const OLD_ACCOUNT_SOURCE = "old_account";

export function requestAuthDialog(source = "unknown") {
  if (!signInEnabled || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AUTH_DIALOG_REQUEST_EVENT, { detail: { source } }));
}
