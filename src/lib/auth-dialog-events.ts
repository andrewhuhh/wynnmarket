export const AUTH_DIALOG_REQUEST_EVENT = "wynnmarket:auth-dialog-request";

export const signInEnabled = process.env.NEXT_PUBLIC_SIGN_IN_ENABLED !== "false";

export function requestAuthDialog(source = "unknown") {
  if (!signInEnabled || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AUTH_DIALOG_REQUEST_EVENT, { detail: { source } }));
}
