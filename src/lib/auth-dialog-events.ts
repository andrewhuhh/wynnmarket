export const AUTH_DIALOG_REQUEST_EVENT = "wynnmarket:auth-dialog-request";

export const signInEnabled =
  process.env.NEXT_PUBLIC_SIGN_IN_ENABLED !== "false" && process.env.NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED === "true";

export function requestAuthDialog(source = "unknown") {
  if (!signInEnabled || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AUTH_DIALOG_REQUEST_EVENT, { detail: { source } }));
}
