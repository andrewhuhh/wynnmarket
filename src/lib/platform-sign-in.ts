import { signInEnabled } from "@/lib/auth-dialog-events";

/** The platform is the only way to sign in, so this is off when sign-in is. */
export const platformSignInEnabled = signInEnabled;

/** What accounts from before the platform signed in with. Each has the platform's name for it, as a scope. */
export type OldLogin = "discord" | "google";

const OLD_LOGINS_BY_SETTING: Record<string, OldLogin[] | undefined> = {
  discord: ["discord"],
  "discord google": ["discord", "google"],
};

/** What the platform is asked for at sign-in, to find an old account with the same ID. Nothing for any other setting. */
export const OLD_LOGINS = OLD_LOGINS_BY_SETTING[process.env.NEXT_PUBLIC_PLATFORM_OLD_ACCOUNT_SCOPES ?? ""] ?? [];
