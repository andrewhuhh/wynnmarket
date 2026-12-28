"use client";

/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import type { ComponentPropsWithoutRef } from "react";
import Image from "next/image";
import { useTheme } from "next-themes";
import { useSearchParams } from "next/navigation";
import type { Session, User as SupabaseUser } from "@supabase/supabase-js";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useMediaQuery } from "@/lib/use-media-query";
import { isSupabaseConfigured, supabaseBrowser } from "@/lib/supabase-client";
import { cn } from "@/lib/utils";
import { LogOut } from "lucide-react";
import {
  APP_NAV_BASE_TOTAL,
  AppNavigation,
} from "@/components/layout/app-navigation";
import { ToolsList, TOOLS_TOTAL } from "@/components/layout/tools-list";
import { useMounted } from "@/lib/use-mounted";
import {
  getAuthRedirectState,
  getCleanAuthRedirectUrl,
  getOldSignInUrl,
  getPlatformSignInUrl,
  replaceAuthRedirectHistory,
} from "@/lib/auth-url";
import { GlossaryDialog } from "@/components/layout/glossary-dialog";
import { FeedbackDialog } from "@/components/layout/feedback-dialog";
import { ChangelogDialog } from "@/components/layout/changelog-dialog";
import { ProfileDialog } from "@/components/layout/profile-dialog";
import {
  trackEvent,
} from "@/lib/analytics";
import { OLD_ACCOUNT, takeOldAccountMessage } from "@/lib/old-account-outcome";
import { AUTH_DIALOG_REQUEST_EVENT, signInEnabled } from "@/lib/auth-dialog-events";
import { canConnectOldAccounts, platformSignInEnabled } from "@/lib/platform-sign-in";
import {
  useWynncraftConnection,
  type WynncraftConnectionSummary,
} from "@/lib/wynncraft-connection-client";

type AuthProvider = "google" | "discord";
type AuthPendingAction = AuthProvider | "sign-out" | null;
type AuthToastEvent = "SIGNED_IN" | "SIGNED_OUT";

interface AppMenuState {
  menuOpen: boolean;
  authDialogOpen: boolean;
  /** Whether the platform's sign-in dialog is at connecting an old account. */
  oldAccountChosen: boolean;
  profileDialogOpen: boolean;
  authPending: AuthPendingAction;
  glossaryOpen: boolean;
  feedbackOpen: boolean;
  changelogOpen: boolean;
  session: Session | null;
}

type AppMenuAction = Partial<AppMenuState>;

const initialAppMenuState: AppMenuState = {
  menuOpen: false,
  authDialogOpen: false,
  oldAccountChosen: false,
  profileDialogOpen: false,
  authPending: null,
  glossaryOpen: false,
  feedbackOpen: false,
  changelogOpen: false,
  session: null,
};

const DISCORD_INVITE_URL = "https://discord.gg/JcxJUEZZvc";

function appMenuReducer(state: AppMenuState, action: AppMenuAction): AppMenuState {
  return { ...state, ...action };
}

let lastAuthToast: { event: AuthToastEvent; shownAt: number } | null = null;
// react-doctor-disable-next-line react-doctor/no-secrets-in-client-code -- This is a public localStorage key, not a credential.
const AUTH_SIGN_IN_PENDING_KEY = "wynnmarket:auth-sign-in-pending";

function showAuthToastOnce(event: AuthToastEvent) {
  const now = Date.now();

  if (lastAuthToast?.event === event && now - lastAuthToast.shownAt < 1500) {
    return;
  }

  lastAuthToast = { event, shownAt: now };
  toast.success(event === "SIGNED_IN" ? "Signed in" : "Signed out");
}

interface SectionHeaderProps {
  label: string;
  count?: number;
}

function SectionHeader({ label, count }: SectionHeaderProps) {
  return (
    <div className="flex items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
      <span>{label}</span>
      {typeof count === "number" && (
        <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium tabular-nums normal-case tracking-normal text-muted-foreground">
          {count}
        </span>
      )}
    </div>
  );
}

function getUserAvatarUrl(user: SupabaseUser | null | undefined): string | null {
  const metadata = user?.user_metadata;
  const avatarUrl = metadata?.avatar_url ?? metadata?.picture;

  return typeof avatarUrl === "string" && avatarUrl.length > 0 ? avatarUrl : null;
}

function getUserDisplayName(user: SupabaseUser | null | undefined): string {
  const metadata = user?.user_metadata;
  const displayName =
    metadata?.full_name ??
    metadata?.name ??
    metadata?.user_name ??
    metadata?.preferred_username;

  if (typeof displayName === "string" && displayName.trim().length > 0) {
    return displayName;
  }

  return user?.email ?? "Signed in";
}

function getUserAuthProvider(user: SupabaseUser | null | undefined) {
  const provider = user?.app_metadata?.provider;
  return typeof provider === "string" && provider.trim().length > 0 ? provider : null;
}

function AuthAvatar({
  user,
  className,
  avatarUrlOverride,
  altOverride,
  pixelated = false,
}: {
  user?: SupabaseUser | null;
  className?: string;
  avatarUrlOverride?: string | null;
  altOverride?: string;
  pixelated?: boolean;
}) {
  const avatarUrl = avatarUrlOverride ?? getUserAvatarUrl(user);
  const displayName = altOverride ?? getUserDisplayName(user);

  if (avatarUrl) {
    return (
      // react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- Auth avatars come from user/provider URLs and need native fallback behavior.
      <img
        src={avatarUrl}
        alt={displayName}
        referrerPolicy="no-referrer"
        style={pixelated ? { imageRendering: "pixelated" } : undefined}
        className={cn(
          "size-7 object-cover",
          pixelated ? "rounded-[calc(var(--radius)-2px)]" : "rounded-full",
          className
        )}
      />
    );
  }

  return (
    <Image
      src="/category-icons/user.png"
      alt=""
      width={20}
      height={20}
      className={cn("size-4 object-contain [image-rendering:pixelated]", className)}
      aria-hidden="true"
    />
  );
}

function AuthProviderIcon({ provider }: { provider: AuthProvider }) {
  if (provider === "google") {
    return (
      // react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- Static auth provider icons are tiny SVG assets.
      <img src="/auth/google.svg" alt="" className="size-4" aria-hidden="true" />
    );
  }

  if (provider === "discord") {
    return (
      // react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- Static auth provider icons are tiny SVG assets.
      <img src="/auth/discord.svg" alt="" className="h-4 w-5" aria-hidden="true" />
    );
  }

  return null;
}

function AuthMenuSection({
  session,
  authPending,
  inlineSignOut = false,
  onOpenAuthDialog,
  onOpenProfile,
  onSignOut,
}: {
  session: Session | null;
  authPending: AuthPendingAction;
  inlineSignOut?: boolean;
  onOpenAuthDialog: () => void;
  onOpenProfile: () => void;
  onSignOut: () => void;
}) {
  const user = session?.user;

  if (!isSupabaseConfigured) {
    return (
      <div className="rounded-lg px-2.5 py-2 text-xs text-muted-foreground">
        Auth unavailable
      </div>
    );
  }

  if (user) {
    return (
      <div className={cn(inlineSignOut ? "flex items-center gap-2" : "space-y-1")}>
        <button
          type="button"
          onClick={onOpenProfile}
          className={cn(
            "flex min-w-0 items-center gap-2 overflow-hidden rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent",
            inlineSignOut ? "flex-1" : "w-full"
          )}
        >
          <AuthAvatar user={user} className="shrink-0" />
          <div className="min-w-0 flex-1 overflow-hidden">
            <p className="truncate text-sm font-medium">{getUserDisplayName(user)}</p>
            <p className="truncate text-xs text-muted-foreground">View profile</p>
          </div>
        </button>
        <button
          type="button"
          onClick={onSignOut}
          disabled={authPending !== null}
          className={cn(
            "inline-flex h-9 items-center gap-2 rounded-lg px-2.5 text-sm font-medium transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50",
            inlineSignOut ? "w-auto shrink-0" : "w-full min-w-0"
          )}
        >
          <span className="flex size-5 shrink-0 items-center justify-center text-primary">
            <LogOut className="size-4" />
          </span>
          <span className="truncate">{authPending === "sign-out" ? "Signing out..." : "Sign out"}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        aria-label="Sign in or sign up"
        onClick={onOpenAuthDialog}
        disabled={authPending !== null}
        className="inline-flex h-9 w-full min-w-0 items-center gap-2 rounded-lg px-2.5 text-sm font-medium transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
      >
        <span className="flex size-5 shrink-0 items-center justify-center text-primary">
          <Image
            src="/category-icons/user.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        </span>
        <span className="truncate">Sign in/up</span>
      </button>
    </div>
  );
}

function AuthProviderButtons({
  authPending,
  onProviderSelect,
}: {
  authPending: AuthPendingAction;
  onProviderSelect: (provider: AuthProvider) => void;
}) {
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        className="h-10 w-full justify-start gap-3"
        onClick={() => onProviderSelect("google")}
        disabled={authPending !== null}
      >
        <span className="flex size-5 shrink-0 items-center justify-center">
          <AuthProviderIcon provider="google" />
        </span>
        <span>{authPending === "google" ? "Opening..." : "Continue with Google"}</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        className="h-10 w-full justify-start gap-3"
        onClick={() => onProviderSelect("discord")}
        disabled={authPending !== null}
      >
        <span className="flex size-5 shrink-0 items-center justify-center">
          <AuthProviderIcon provider="discord" />
        </span>
        <span>{authPending === "discord" ? "Opening..." : "Continue with Discord"}</span>
      </Button>
    </div>
  );
}

function PlatformSignInDialog({
  open,
  authPending,
  oldAccountChosen,
  onOpenChange,
  onOldAccountChosenChange,
  onOldProviderSelect,
}: {
  open: boolean;
  authPending: AuthPendingAction;
  oldAccountChosen: boolean;
  onOpenChange: (open: boolean) => void;
  onOldAccountChosenChange: (oldAccountChosen: boolean) => void;
  onOldProviderSelect: (provider: AuthProvider) => void;
}) {
  if (oldAccountChosen) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Connect your old account</DialogTitle>
            <DialogDescription>
              Sign in the way you used to, then with your Minecraft player. Your saved items and trades move to that
              player. You can only do this once.
            </DialogDescription>
          </DialogHeader>
          <AuthProviderButtons authPending={authPending} onProviderSelect={onOldProviderSelect} />
          <Button type="button" variant="ghost" className="h-10 w-full" onClick={() => onOldAccountChosenChange(false)}>
            Back
          </Button>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Sign in/up</DialogTitle>
          <DialogDescription>
            Use your Minecraft player. If you linked it here before, your saved items and trades come back.
          </DialogDescription>
        </DialogHeader>
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-10 w-full justify-start gap-3 whitespace-normal text-left"
          onClick={() => {
            trackEvent("auth_provider_clicked", { provider: "platform" });
            window.sessionStorage.setItem(AUTH_SIGN_IN_PENDING_KEY, "platform");
            window.location.assign(getPlatformSignInUrl());
          }}
        >
          <AuthAvatar className="size-5 shrink-0" />
          Continue with Minecraft
        </Button>
        {canConnectOldAccounts ? (
          <Button type="button" variant="ghost" className="h-10 w-full" onClick={() => onOldAccountChosenChange(true)}>
            I had an account before
          </Button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function AuthDialog({
  open,
  authPending,
  onOpenChange,
  onProviderSelect,
}: {
  open: boolean;
  authPending: AuthPendingAction;
  onOpenChange: (open: boolean) => void;
  onProviderSelect: (provider: AuthProvider) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Sign in/up</DialogTitle>
          <DialogDescription>
            Use Google or Discord to save items to your account.
          </DialogDescription>
        </DialogHeader>
        <AuthProviderButtons authPending={authPending} onProviderSelect={onProviderSelect} />
      </DialogContent>
    </Dialog>
  );
}

function ThemeToggleRow({
  onAction,
  className,
  showText = false,
  variant,
}: {
  onAction: () => void;
  className?: string;
  showText?: boolean;
  variant?: "button" | "menu";
}) {
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    requestAnimationFrame(() => {
      setMounted(true);
    });
  }, []);

  const isDark = mounted && theme === "dark";
  const nextThemeLabel = mounted ? (isDark ? "Switch to light" : "Switch to dark") : "Toggle theme";

  return (
    <MoreActionButton
      icon={
        <Image
          src={isDark ? "/category-icons/light.png" : "/category-icons/dark.png"}
          alt=""
          width={20}
          height={20}
          className="size-5 object-contain [image-rendering:pixelated]"
          aria-hidden="true"
        />
      }
      label={nextThemeLabel}
      text={showText ? nextThemeLabel : undefined}
      className={className}
      variant={variant}
      onClick={() => {
        if (!mounted) return;
        const nextTheme = isDark ? "light" : "dark";
        setTheme(nextTheme);
        trackEvent("theme_changed", { theme: nextTheme });
        onAction();
      }}
    />
  );
}

interface MoreActionButtonProps {
  icon: React.ReactNode;
  label: string;
  text?: string;
  className?: string;
  variant?: "button" | "menu";
  onClick: () => void;
}

function MoreActionButton({
  icon,
  label,
  text,
  className,
  variant = "button",
  onClick,
}: MoreActionButtonProps) {
  const isMenu = variant === "menu";

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "inline-flex min-w-0 items-center gap-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        isMenu
          ? "h-9 w-full justify-start rounded-lg border-0 bg-transparent px-2.5 hover:bg-accent"
          : "h-10 justify-center rounded-full border border-border bg-card px-3 shadow-sm hover:bg-accent data-[icon-only=true]:w-10 data-[icon-only=true]:px-0",
        className
      )}
      data-icon-only={!text && !isMenu}
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-primary">
        {icon}
      </span>
      {text ? <span className="truncate">{text}</span> : null}
    </button>
  );
}

function MoreActionLink({
  icon,
  label,
  text,
  href,
  className,
  variant = "button",
  onClick,
}: MoreActionButtonProps & { href: string }) {
  const isMenu = variant === "menu";

  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={label}
      className={cn(
        "inline-flex min-w-0 items-center gap-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        isMenu
          ? "h-9 w-full justify-start rounded-lg border-0 bg-transparent px-2.5 hover:bg-accent"
          : "h-10 justify-center rounded-full border border-border bg-card px-3 shadow-sm hover:bg-accent data-[icon-only=true]:w-10 data-[icon-only=true]:px-0",
        className
      )}
      data-icon-only={!text && !isMenu}
      onClick={onClick}
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-primary">
        {icon}
      </span>
      {text ? <span className="truncate">{text}</span> : null}
    </a>
  );
}

function useAuthSessionSync(
  dispatchMenu: (action: AppMenuAction) => void,
  wynncraftConnection: WynncraftConnectionSummary | null
) {
  const previousUserIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!supabaseBrowser) return;

    const authClient = supabaseBrowser;
    let active = true;

    const completeLegacyImplicitRedirect = async () => {
      const redirectState = getAuthRedirectState();
      if (platformSignInEnabled || !redirectState.hasOAuthHashParams) {
        return;
      }

      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const accessToken = hashParams.get("access_token");
      const refreshToken = hashParams.get("refresh_token");

      if (!accessToken || !refreshToken) {
        return;
      }

      const { error } = await authClient.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });

      if (error) {
        console.error("Failed to complete OAuth hash redirect:", error);
      }
    };

    const scrubCompletedAuthRedirect = (hasSession: boolean) => {
      const redirectState = getAuthRedirectState();

      if (!redirectState.hasOAuthParams) {
        return;
      }

      replaceAuthRedirectHistory(undefined, {
        includeCode: hasSession || !redirectState.hasAuthCode,
      });
    };

    void (async () => {
      try {
        await completeLegacyImplicitRedirect();
      } catch (error) {
        console.error("Failed to process OAuth redirect:", error);
      }

      try {
        const { data } = await authClient.auth.getSession();

        if (active) {
          dispatchMenu({ session: data.session });
          previousUserIdRef.current = data.session?.user.id ?? null;
          scrubCompletedAuthRedirect(Boolean(data.session));

          if (
            data.session?.user.id &&
            window.sessionStorage.getItem(AUTH_SIGN_IN_PENDING_KEY) !== null
          ) {
            trackEvent(
              "auth_signed_in",
              {
                provider: getUserAuthProvider(data.session.user),
                has_wynncraft_connection: Boolean(wynncraftConnection),
              }
            );
            showAuthToastOnce("SIGNED_IN");
            window.sessionStorage.removeItem(AUTH_SIGN_IN_PENDING_KEY);
          }
        }
      } catch (error) {
        console.error("Failed to load auth session:", error);
      }
    })();

    const {
      data: { subscription },
    } = authClient.auth.onAuthStateChange((event, nextSession) => {
      const previousUserId = previousUserIdRef.current;
      const nextUserId = nextSession?.user.id ?? null;
      dispatchMenu({ session: nextSession });
      previousUserIdRef.current = nextUserId;

      if (event === "SIGNED_IN") {
        scrubCompletedAuthRedirect(Boolean(nextSession));

        const hasPendingSignIn =
          typeof window !== "undefined" &&
          window.sessionStorage.getItem(AUTH_SIGN_IN_PENDING_KEY) !== null;

        if (hasPendingSignIn && nextUserId && previousUserId !== nextUserId) {
          trackEvent(
            "auth_signed_in",
            {
              provider: nextSession ? getUserAuthProvider(nextSession.user) : null,
              has_wynncraft_connection: Boolean(wynncraftConnection),
            }
          );
          showAuthToastOnce(event);
        }

        window.sessionStorage.removeItem(AUTH_SIGN_IN_PENDING_KEY);
      }

      if (event === "SIGNED_OUT") {
        if (previousUserId && !nextUserId) {
          trackEvent("auth_signed_out", { source: "auth_state_change" });
          showAuthToastOnce(event);
        }
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [dispatchMenu, wynncraftConnection]);
}

export function AppMenu({
  triggerShortcut,
  contentSide = "right",
  contentAlign = "end",
  triggerClassName,
  railExpanded = false,
  railHoverEnabled = false,
}: {
  triggerShortcut?: string;
  contentSide?: "top" | "bottom" | "left" | "right";
  contentAlign?: "start" | "center" | "end";
  triggerClassName?: string;
  railExpanded?: boolean;
  railHoverEnabled?: boolean;
} = {}) {
  const [state, dispatchMenu] = useReducer(appMenuReducer, initialAppMenuState);
  const {
    menuOpen,
    authDialogOpen,
    oldAccountChosen,
    profileDialogOpen,
    authPending,
    glossaryOpen,
    feedbackOpen,
    changelogOpen,
    session,
  } = state;
  const searchParams = useSearchParams();
  const { connection: wynncraftConnection } = useWynncraftConnection();
  const isDesktop = useMediaQuery("(min-width: 768px)");
  const isWideDesktop = useMediaQuery("(min-width: 1280px)");
  const isRailTrigger = Boolean(triggerShortcut);
  const mounted = useMounted();
  const handlesGlobalAuthRequests = isRailTrigger ? isWideDesktop : !isWideDesktop;
  const linkedAvatarUrl = session ? wynncraftConnection?.player_head_url : null;
  const linkedAvatarAlt = wynncraftConnection?.username
    ? `${wynncraftConnection.username} Minecraft face`
    : undefined;
  const resolvedContentSide = isRailTrigger || isWideDesktop ? contentSide : "top";
  useAuthSessionSync(dispatchMenu, wynncraftConnection);

  const setMenuOpen = useCallback((menuOpen: boolean) => dispatchMenu({ menuOpen }), []);
  const setAuthDialogOpen = useCallback(
    (authDialogOpen: boolean) => dispatchMenu({ authDialogOpen }),
    []
  );
  const setProfileDialogOpen = useCallback(
    (profileDialogOpen: boolean) => dispatchMenu({ profileDialogOpen }),
    []
  );
  const setGlossaryOpen = useCallback(
    (glossaryOpen: boolean) => dispatchMenu({ glossaryOpen }),
    []
  );
  const setFeedbackOpen = useCallback(
    (feedbackOpen: boolean) => dispatchMenu({ feedbackOpen }),
    []
  );
  const setChangelogOpen = useCallback(
    (changelogOpen: boolean) => dispatchMenu({ changelogOpen }),
    []
  );

  const closeMenu = useCallback(() => dispatchMenu({ menuOpen: false }), []);

  const openAuthDialog = useCallback(() => {
    trackEvent("auth_dialog_opened", { source: "account_menu" });
    closeMenu();
    dispatchMenu({ authDialogOpen: true, oldAccountChosen: false });
  }, [closeMenu]);

  const signIn = async (provider: AuthProvider) => {
    if (!supabaseBrowser) return;

    trackEvent("auth_provider_clicked", { provider });
    dispatchMenu({ authPending: provider });
    window.sessionStorage.setItem(AUTH_SIGN_IN_PENDING_KEY, provider);
    const { error } = await supabaseBrowser.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: getCleanAuthRedirectUrl(),
      },
    });

    if (error) {
      trackEvent("auth_oauth_failed", {
        provider,
        error_type: error.name || "oauth_start_error",
      });
      console.error(`Failed to sign in with ${provider}:`, error);
      toast.error("Sign in failed", {
        description: error.message,
      });
      window.sessionStorage.removeItem(AUTH_SIGN_IN_PENDING_KEY);
      dispatchMenu({ authPending: null });
      return;
    }

    trackEvent("auth_oauth_started", { provider });
  };

  const signInToOldAccount = async (provider: AuthProvider) => {
    trackEvent("auth_provider_clicked", { provider: `old_${provider}` });
    dispatchMenu({ authPending: provider });
    try {
      window.location.assign(await getOldSignInUrl(provider));
    } catch (error) {
      toast.error("Could not start that sign-in", { description: (error as Error).message });
      dispatchMenu({ authPending: null });
    }
  };

  const openProfile = () => {
    closeMenu();
    requestAnimationFrame(() => {
      dispatchMenu({ profileDialogOpen: true });
    });
  };

  const signOut = async () => {
    if (!supabaseBrowser) return;

    dispatchMenu({ authPending: "sign-out" });
    window.sessionStorage.removeItem(AUTH_SIGN_IN_PENDING_KEY);
    const { error } = await supabaseBrowser.auth.signOut({ scope: "local" });

    if (error) {
      console.error("Failed to sign out:", error);
      toast.error("Sign out failed", {
        description: error.message,
      });
    } else {
      trackEvent("auth_signed_out", { source: "account_menu" });
      closeMenu();
    }

    dispatchMenu({ authPending: null });
  };

  useEffect(() => {
    const handleAuthDialogRequest = (event: Event) => {
      if (!handlesGlobalAuthRequests) {
        return;
      }

      const source =
        event instanceof CustomEvent && typeof event.detail?.source === "string"
          ? event.detail.source
          : "unknown";
      trackEvent("auth_dialog_requested", { source });
      trackEvent("auth_dialog_opened", { source });
      closeMenu();
      dispatchMenu({ authDialogOpen: true, oldAccountChosen: source === OLD_ACCOUNT });
    };

    window.addEventListener(AUTH_DIALOG_REQUEST_EVENT, handleAuthDialogRequest);

    return () => {
      window.removeEventListener(AUTH_DIALOG_REQUEST_EVENT, handleAuthDialogRequest);
    };
  }, [closeMenu, handlesGlobalAuthRequests]);

  useEffect(() => {
    if (searchParams.get("profile") !== "1") {
      return;
    }

    requestAnimationFrame(() => {
      dispatchMenu({ profileDialogOpen: true });
    });

    const status = searchParams.get("wynncraft");
    if (status === "connected") {
      toast.success("Wynncraft account linked");
    } else if (status === "error") {
      toast.error("Wynncraft link failed");
    }

    const url = new URL(window.location.href);
    url.searchParams.delete("profile");
    url.searchParams.delete("wynncraft");
    url.searchParams.delete("reason");
    window.history.replaceState(null, "", url.toString());
  }, [searchParams]);

  useEffect(() => {
    if (!platformSignInEnabled || searchParams.get("sign_in") !== "failed") return;

    window.sessionStorage.removeItem(AUTH_SIGN_IN_PENDING_KEY);
    // The menu is on the page more than once, and the ID keeps it to one message.
    toast.error("Sign in failed", { id: "platform-sign-in-failed", description: "Try again in a moment." });
    const url = new URL(window.location.href);
    url.searchParams.delete("sign_in");
    window.history.replaceState(null, "", url.toString());
  }, [searchParams]);

  useEffect(() => {
    if (!platformSignInEnabled || !searchParams.has(OLD_ACCOUNT)) return;

    const url = new URL(getCleanAuthRedirectUrl());
    const message = takeOldAccountMessage(url);
    window.history.replaceState(null, "", url.toString());
    if (!message) return;
    const { type, title, description } = message;
    toast[type](title, { id: "old-account", description, duration: 15_000 });
  }, [searchParams]);

  const openGlossary = () => {
    trackEvent("dialog_opened", { dialog: "glossary" });
    closeMenu();
    dispatchMenu({ glossaryOpen: true });
  };

  const openFeedback = () => {
    trackEvent("dialog_opened", { dialog: "feedback" });
    closeMenu();
    dispatchMenu({ feedbackOpen: true });
  };

  const openChangelog = () => {
    trackEvent("changelog_opened", { source: "account_menu" });
    closeMenu();
    dispatchMenu({ changelogOpen: true });
  };

  const triggerButton = (
    <Button
      variant="secondary"
      size="icon"
      className="size-9 overflow-hidden border shadow"
      aria-label="Open menu"
      aria-expanded={menuOpen}
    >
      <AuthAvatar
        user={session?.user}
        avatarUrlOverride={linkedAvatarUrl}
        altOverride={linkedAvatarAlt}
        pixelated={Boolean(linkedAvatarUrl)}
      />
    </Button>
  );

  const menuBody = (
    <MobileMenuBody
      mounted={mounted}
      session={session}
      authPending={authPending}
      onOpenAuthDialog={openAuthDialog}
      onOpenProfile={openProfile}
      onSignOut={signOut}
      onCloseMenu={closeMenu}
      onOpenGlossary={openGlossary}
      onOpenFeedback={openFeedback}
      onOpenChangelog={openChangelog}
    />
  );

  const desktopActions = (
    <DesktopMenuActions
      session={session}
      authPending={authPending}
      onOpenAuthDialog={openAuthDialog}
      onOpenProfile={openProfile}
      onSignOut={signOut}
      onCloseMenu={closeMenu}
      onOpenGlossary={openGlossary}
      onOpenFeedback={openFeedback}
      onOpenChangelog={openChangelog}
    />
  );

  const desktopTriggerButton = (
    <DesktopMenuTrigger
      triggerState={{
        kind: isRailTrigger ? "rail" : "button",
        expanded: railExpanded,
        hoverEnabled: railHoverEnabled,
        open: menuOpen,
      }}
      triggerShortcut={triggerShortcut}
      triggerClassName={triggerClassName}
      session={session}
      linkedAvatarUrl={linkedAvatarUrl}
      linkedAvatarAlt={linkedAvatarAlt}
    />
  );

  return (
    <>
      {isDesktop ? (
        isRailTrigger ? (
          <Popover open={menuOpen} onOpenChange={setMenuOpen}>
            <PopoverTrigger asChild>
              {desktopTriggerButton}
            </PopoverTrigger>
            <PopoverContent
              side={resolvedContentSide}
              align={contentAlign}
              sideOffset={12}
              className="w-48 rounded-xl p-1.5"
            >
              {desktopActions}
            </PopoverContent>
          </Popover>
        ) : (
          <Tooltip>
            <Popover open={menuOpen} onOpenChange={setMenuOpen}>
              <PopoverTrigger asChild>
                <TooltipTrigger asChild>{desktopTriggerButton}</TooltipTrigger>
              </PopoverTrigger>
              <PopoverContent
                side={resolvedContentSide}
                align={contentAlign}
                sideOffset={12}
                className="w-48 rounded-xl p-1.5"
              >
                {desktopActions}
              </PopoverContent>
            </Popover>
            <TooltipContent side="right" sideOffset={10} className="flex items-center gap-3 px-3 py-2">
              <span>Open menu</span>
            </TooltipContent>
          </Tooltip>
        )
      ) : (
        <Drawer open={menuOpen} onOpenChange={setMenuOpen}>
          <DrawerTrigger asChild>{triggerButton}</DrawerTrigger>
          <DrawerContent>
            <DrawerHeader className="text-left">
              <DrawerTitle>Menu</DrawerTitle>
              <DrawerDescription>Tools, settings, and more.</DrawerDescription>
            </DrawerHeader>
            <div className="max-h-[70vh] overflow-y-auto px-4 pb-[calc(--spacing(6)+env(safe-area-inset-bottom))]">
              {menuBody}
            </div>
          </DrawerContent>
        </Drawer>
      )}
      {platformSignInEnabled ? (
        <PlatformSignInDialog
          open={authDialogOpen}
          authPending={authPending}
          oldAccountChosen={oldAccountChosen}
          onOpenChange={setAuthDialogOpen}
          onOldAccountChosenChange={(oldAccountChosen) => dispatchMenu({ oldAccountChosen })}
          onOldProviderSelect={signInToOldAccount}
        />
      ) : (
        <AuthDialog
          open={authDialogOpen}
          authPending={authPending}
          onOpenChange={setAuthDialogOpen}
          onProviderSelect={signIn}
        />
      )}
      <GlossaryDialog open={glossaryOpen} onOpenChange={setGlossaryOpen} />
      <FeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
      <ChangelogDialog hideTrigger open={changelogOpen} onOpenChange={setChangelogOpen} />
      <ProfileDialog open={profileDialogOpen} onOpenChange={setProfileDialogOpen} />
    </>
  );
}

interface MenuActionCallbacks {
  onOpenAuthDialog: () => void;
  onOpenProfile: () => void;
  onSignOut: () => void;
  onCloseMenu: () => void;
  onOpenGlossary: () => void;
  onOpenFeedback: () => void;
  onOpenChangelog: () => void;
}

interface MenuActionSectionProps extends MenuActionCallbacks {
  session: Session | null;
  authPending: AuthPendingAction;
}

function MobileMenuBody({
  mounted,
  session,
  authPending,
  onOpenAuthDialog,
  onOpenProfile,
  onSignOut,
  onCloseMenu,
  onOpenGlossary,
  onOpenFeedback,
  onOpenChangelog,
}: MenuActionSectionProps & { mounted: boolean }) {
  const navCount = APP_NAV_BASE_TOTAL + 1;

  return (
    <div className="space-y-5">
      <section className="space-y-2 lg:hidden">
        <SectionHeader label="Navigate" count={navCount} />
        <AppNavigation onActionStart={onCloseMenu} showMobileHiddenItems />
      </section>

      {mounted ? (
        <section className="space-y-2 lg:hidden">
          <SectionHeader label="Tools" count={TOOLS_TOTAL} />
          <ToolsList onActionStart={onCloseMenu} className="grid grid-cols-2 gap-2" card />
        </section>
      ) : null}

      {session || signInEnabled ? (
        <section className="space-y-2">
          <SectionHeader label="Account" />
          <AuthMenuSection
            session={session}
            authPending={authPending}
            inlineSignOut
            onOpenAuthDialog={onOpenAuthDialog}
            onOpenProfile={onOpenProfile}
            onSignOut={onSignOut}
          />
        </section>
      ) : null}

      <MenuMoreSection
        onCloseMenu={onCloseMenu}
        onOpenGlossary={onOpenGlossary}
        onOpenFeedback={onOpenFeedback}
        onOpenChangelog={onOpenChangelog}
      />
    </div>
  );
}

function DesktopMenuActions({
  session,
  authPending,
  onOpenAuthDialog,
  onOpenProfile,
  onSignOut,
  onCloseMenu,
  onOpenGlossary,
  onOpenFeedback,
  onOpenChangelog,
}: MenuActionSectionProps) {
  return (
    <div className="space-y-1">
      {session || signInEnabled ? (
        <>
          <AuthMenuSection
            session={session}
            authPending={authPending}
            onOpenAuthDialog={onOpenAuthDialog}
            onOpenProfile={onOpenProfile}
            onSignOut={onSignOut}
          />
          <div className="my-1 h-px bg-border" />
        </>
      ) : null}
      <MenuMoreActions
        onCloseMenu={onCloseMenu}
        onOpenGlossary={onOpenGlossary}
        onOpenFeedback={onOpenFeedback}
        onOpenChangelog={onOpenChangelog}
      />
    </div>
  );
}

function MenuMoreSection({
  onCloseMenu,
  onOpenGlossary,
  onOpenFeedback,
  onOpenChangelog,
}: Pick<MenuActionCallbacks, "onCloseMenu" | "onOpenGlossary" | "onOpenFeedback" | "onOpenChangelog">) {
  return (
    <section className="space-y-2">
      <SectionHeader label="More" />
      <div className="space-y-1">
        <MenuMoreActions
          onCloseMenu={onCloseMenu}
          onOpenGlossary={onOpenGlossary}
          onOpenFeedback={onOpenFeedback}
          onOpenChangelog={onOpenChangelog}
        />
      </div>
    </section>
  );
}

function MenuMoreActions({
  onCloseMenu,
  onOpenGlossary,
  onOpenFeedback,
  onOpenChangelog,
}: Pick<MenuActionCallbacks, "onCloseMenu" | "onOpenGlossary" | "onOpenFeedback" | "onOpenChangelog">) {
  return (
    <>
      <MoreActionButton
        icon={
          <Image
            src="/category-icons/changelog.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        }
        text="Changelog"
        label="View changelog"
        variant="menu"
        onClick={onOpenChangelog}
      />
      <MoreActionButton
        icon={
          <Image
            src="/category-icons/glossary.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        }
        text="Glossary"
        label="Glossary"
        variant="menu"
        onClick={onOpenGlossary}
      />
      <MoreActionButton
        icon={
          <Image
            src="/category-icons/feedback.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        }
        text="Feedback"
        label="Send feedback"
        variant="menu"
        onClick={onOpenFeedback}
      />
      <ThemeToggleRow onAction={onCloseMenu} showText variant="menu" />
      <MoreActionLink
        href={DISCORD_INVITE_URL}
        icon={
          <Image
            src="/category-icons/discord.png"
            alt=""
            width={20}
            height={20}
            className="size-5 object-contain [image-rendering:pixelated]"
            aria-hidden="true"
          />
        }
        text="Discord"
        label="Join Discord"
        variant="menu"
        onClick={() => {
          trackEvent("external_link_clicked", { destination: "discord", source: "account_menu" });
          onCloseMenu();
        }}
      />
    </>
  );
}

interface DesktopMenuTriggerProps extends Omit<ComponentPropsWithoutRef<"button">, "children"> {
  triggerState: {
    kind: "rail" | "button";
    expanded: boolean;
    hoverEnabled: boolean;
    open: boolean;
  };
  triggerShortcut?: string;
  triggerClassName?: string;
  session: Session | null;
  linkedAvatarUrl: string | null | undefined;
  linkedAvatarAlt: string | undefined;
}

function DesktopMenuTrigger({
  triggerState,
  triggerShortcut,
  triggerClassName,
  session,
  linkedAvatarUrl,
  linkedAvatarAlt,
  className,
  ...triggerProps
}: DesktopMenuTriggerProps) {
  if (triggerState.kind === "rail") {
    return (
      <button
        {...triggerProps}
        type="button"
        className={cn(
          "flex h-8 w-8 max-w-full items-center gap-2 overflow-hidden rounded-md px-0 text-sm text-muted-foreground transition-[background-color,color,width] duration-150 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50",
          triggerState.expanded && "w-full",
          triggerState.hoverEnabled && "group-hover/app-rail:w-full group-focus-within/app-rail:w-full",
          className
        )}
        aria-label="Open menu"
        aria-expanded={triggerState.open}
        data-rail-shortcut={triggerShortcut?.toLowerCase()}
      >
        <span className="flex size-8 shrink-0 items-center justify-center">
          <AuthAvatar
            user={session?.user}
            className="size-4"
            avatarUrlOverride={linkedAvatarUrl}
            altOverride={linkedAvatarAlt}
            pixelated={Boolean(linkedAvatarUrl)}
          />
        </span>
        <span
          aria-hidden="true"
          className={cn(
            "min-w-0 truncate opacity-0 transition-opacity duration-150",
            triggerState.expanded && "opacity-100",
            triggerState.hoverEnabled && "group-hover/app-rail:opacity-100 group-focus-within/app-rail:opacity-100"
          )}
        >
          Menu
        </span>
      </button>
    );
  }

  return (
    <Button
      {...triggerProps}
      variant="secondary"
      size="icon"
      className={cn(triggerClassName ?? "size-9", "overflow-hidden border shadow", className)}
      aria-label="Open menu"
      aria-expanded={triggerState.open}
    >
      <AuthAvatar
        user={session?.user}
        avatarUrlOverride={linkedAvatarUrl}
        altOverride={linkedAvatarAlt}
        pixelated={Boolean(linkedAvatarUrl)}
      />
    </Button>
  );
}
