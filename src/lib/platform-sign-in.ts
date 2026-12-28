import { signInEnabled } from "@/lib/auth-dialog-events";

/** Sign-in through the shared platform instead of Supabase Auth. Off unless it is turned on. */
export const platformSignInEnabled =
  signInEnabled && process.env.NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED === "true";

/** Off until the platform shares the Google and Discord IDs that old accounts signed in with. */
export const canConnectOldAccounts: boolean = false;
