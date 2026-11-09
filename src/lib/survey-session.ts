const USEFULNESS_SESSION_KEY = "wm_usefulness_completed_this_session";

export function markUsefulnessCompletedThisSession(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.sessionStorage.setItem(USEFULNESS_SESSION_KEY, "1");
}

export function wasUsefulnessCompletedThisSession(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  return window.sessionStorage.getItem(USEFULNESS_SESSION_KEY) === "1";
}
