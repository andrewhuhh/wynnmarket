export const AUTH_DIALOG_REQUEST_EVENT = "wynnmarket:auth-dialog-request";

export function requestAuthDialog(source = "unknown") {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(AUTH_DIALOG_REQUEST_EVENT, { detail: { source } }));
}
