"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, Info, Megaphone, X } from "lucide-react";
import announcements from "../../../announcements.json";
import { Button } from "@/components/ui/button";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

type AnnouncementType = "warning" | "info" | "error" | "primary";

type Announcement = {
  id: string;
  type: AnnouncementType;
  message: string;
  link?: {
    text: string;
    url: string;
  };
  active: boolean;
};

const ANNOUNCEMENT_STYLES = {
  primary: {
    colorClasses: "border-primary/30 bg-primary text-primary-foreground",
    hoverClasses: "hover:bg-primary/90",
    Icon: Megaphone,
  },
  warning: {
    colorClasses: cn(
      "border-amber-200 bg-amber-50 text-amber-900",
      "dark:border-amber-700/50 dark:bg-amber-900/30 dark:text-amber-200",
    ),
    hoverClasses: "hover:bg-amber-200/50 dark:hover:bg-amber-800/40",
    Icon: AlertTriangle,
  },
  info: {
    colorClasses: cn(
      "border-blue-200 bg-blue-50 text-blue-900",
      "dark:border-blue-700/50 dark:bg-blue-900/30 dark:text-blue-200",
    ),
    hoverClasses: "hover:bg-blue-200/50 dark:hover:bg-blue-800/40",
    Icon: Info,
  },
  error: {
    colorClasses: cn(
      "border-red-200 bg-red-50 text-red-900",
      "dark:border-red-700/50 dark:bg-red-900/30 dark:text-red-200",
    ),
    hoverClasses: "hover:bg-red-200/50 dark:hover:bg-red-800/40",
    Icon: AlertCircle,
  },
} satisfies Record<AnnouncementType, { colorClasses: string; hoverClasses: string; Icon: typeof AlertTriangle }>;

const allAnnouncements = announcements as Announcement[];

function getAnnouncementProperties(announcement: Announcement) {
  return {
    announcement_id: announcement.id,
    announcement_type: announcement.type,
    has_link: Boolean(announcement.link),
    link_text: announcement.link?.text ?? null,
    link_url: announcement.link?.url ?? null,
  };
}

export function AnnouncementBanner() {
  const bannerRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const trackedShownIds = useMemo(() => new Set<string>(), []);

  const activeAnnouncements = useMemo(
    () => allAnnouncements.filter((announcement) => announcement.active),
    [],
  );

  useEffect(() => {
    requestAnimationFrame(() => {
      setDismissedIds(
        activeAnnouncements.flatMap((announcement) =>
          window.localStorage.getItem(`announcement-dismissed-${announcement.id}`) === "true"
            ? [announcement.id]
            : []
        ),
      );
      setMounted(true);
    });
  }, [activeAnnouncements]);

  const visibleAnnouncements = useMemo(
    () =>
      activeAnnouncements.filter(
        (announcement) => !dismissedIds.includes(announcement.id),
      ),
    [activeAnnouncements, dismissedIds],
  );

  const visibleAnnouncementIds = useMemo(
    () => visibleAnnouncements.map((announcement) => announcement.id).join(","),
    [visibleAnnouncements],
  );

  useEffect(() => {
    if (!mounted) {
      return;
    }

    visibleAnnouncements.forEach((announcement) => {
      if (trackedShownIds.has(announcement.id)) {
        return;
      }

      trackedShownIds.add(announcement.id);
      trackEvent("announcement_shown", getAnnouncementProperties(announcement));
    });
  }, [mounted, trackedShownIds, visibleAnnouncementIds, visibleAnnouncements]);

  useEffect(() => {
    if (!mounted || visibleAnnouncements.length === 0 || !bannerRef.current) {
      document.documentElement.style.setProperty("--announcement-height", "0px");
      return;
    }

    const updateAnnouncementHeight = () => {
      document.documentElement.style.setProperty(
        "--announcement-height",
        `${bannerRef.current?.offsetHeight ?? 0}px`,
      );
    };

    updateAnnouncementHeight();

    const resizeObserver = new ResizeObserver(updateAnnouncementHeight);
    resizeObserver.observe(bannerRef.current);
    window.addEventListener("resize", updateAnnouncementHeight);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updateAnnouncementHeight);
      document.documentElement.style.setProperty("--announcement-height", "0px");
    };
  }, [mounted, visibleAnnouncements.length]);

  const dismiss = (announcement: Announcement) => {
    window.localStorage.setItem(`announcement-dismissed-${announcement.id}`, "true");
    trackEvent(
      "announcement_dismissed",
      getAnnouncementProperties(announcement),
      { createPersonProfile: true },
    );
    setDismissedIds((current) => [...current, announcement.id]);
  };

  if (!mounted || visibleAnnouncements.length === 0) {
    return null;
  }

  return (
    <div ref={bannerRef} className="fixed inset-x-0 top-0 z-[35]">
      {visibleAnnouncements.map((announcement) => {
        const { colorClasses, hoverClasses, Icon } = ANNOUNCEMENT_STYLES[announcement.type];

        return (
          <div key={announcement.id} className={cn("border-b px-3 py-2", colorClasses)}>
            <div className="mx-auto flex max-w-6xl items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2 text-xs sm:text-sm">
                <Icon className="mt-0.5 size-3.5 shrink-0 sm:size-4" />
                <p className="leading-5 text-pretty">
                  {announcement.message}
                  {announcement.link && (
                    <>
                      {" "}
                      <a
                        href={announcement.link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline hover:opacity-80"
                        onClick={() =>
                          trackEvent(
                            "announcement_link_clicked",
                            getAnnouncementProperties(announcement),
                            { createPersonProfile: true },
                          )
                        }
                      >
                        {announcement.link.text}
                      </a>
                    </>
                  )}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-2xs"
                className={cn(
                  "shrink-0 text-current hover:text-current",
                  hoverClasses,
                )}
                onClick={() => dismiss(announcement)}
                aria-label={`Dismiss ${announcement.type} announcement`}
              >
                <X className="size-4" />
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
