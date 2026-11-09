"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import changelog from "../../../changelog.json";

const LABELS = {
  feature: "New",
  fix: "Fix",
  improvement: "Improved",
  breaking: "Breaking",
} as const;

type ChangeType = keyof typeof LABELS;

type ChangelogEntry = {
  version: string;
  date: string;
  title: string;
  changes: Array<{ type: ChangeType; description: string }>;
};

interface ChangelogDialogProps {
  compactTrigger?: boolean;
  hideTrigger?: boolean;
  menuTrigger?: boolean;
  open?: boolean;
  triggerClassName?: string;
  onOpenChange?: (open: boolean) => void;
}

export function ChangelogDialog({
  compactTrigger = false,
  hideTrigger = false,
  menuTrigger = false,
  open,
  triggerClassName,
  onOpenChange,
}: ChangelogDialogProps = {}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [hasUpdate, setHasUpdate] = useState(false);
  const [mounted, setMounted] = useState(false);
  const resolvedOpen = open ?? internalOpen;
  const setResolvedOpen = onOpenChange ?? setInternalOpen;

  const latest = useMemo(() => {
    const versions = (changelog?.versions ?? []) as ChangelogEntry[];
    return versions[0];
  }, []);

  const groupedChanges = useMemo(() => {
    if (!latest) {
      return {} as Record<ChangeType, string[]>;
    }

    return latest.changes.reduce((acc, change) => {
      const list = acc[change.type] ?? [];
      list.push(change.description);
      acc[change.type] = list;
      return acc;
    }, {} as Record<ChangeType, string[]>);
  }, [latest]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setMounted(true);
      if (!latest?.version) return;

      const lastSeen = localStorage.getItem("lastSeenVersion");
      setHasUpdate(lastSeen !== latest.version);
    });

    return () => cancelAnimationFrame(frame);
  }, [latest?.version]);

  useEffect(() => {
    if (!resolvedOpen || !latest?.version) return;

    localStorage.setItem("lastSeenVersion", latest.version);
    const frame = requestAnimationFrame(() => {
      setHasUpdate(false);
    });

    return () => cancelAnimationFrame(frame);
  }, [resolvedOpen, latest?.version]);

  if (!latest) {
    return null;
  }

  const changeTypes = Object.keys(groupedChanges) as ChangeType[];

  return (
    <Dialog open={resolvedOpen} onOpenChange={setResolvedOpen}>
      {hideTrigger ? null : (
        <DialogTrigger asChild>
          <Button
            variant={menuTrigger ? "ghost" : "secondary"}
            size={menuTrigger || compactTrigger ? "default" : "icon"}
            className={cn(
              "relative",
              menuTrigger
                ? "h-9 w-full justify-start rounded-lg border-0 bg-transparent px-2.5 text-sm font-medium shadow-none hover:bg-accent"
                : cn(
                    "border",
                    compactTrigger
                      ? "h-10 rounded-full border-border bg-card px-3 text-sm shadow-sm hover:bg-accent"
                      : "size-9"
                  ),
              triggerClassName
            )}
            aria-label="View changelog"
          >
            {menuTrigger ? (
              <>
                <span className="flex size-5 shrink-0 items-center justify-center">
                  <Image
                    src="/category-icons/import.png"
                    alt=""
                    width={20}
                    height={20}
                    className="size-5 object-contain [image-rendering:pixelated]"
                    aria-hidden="true"
                  />
                </span>
                <span className="truncate">Changelog</span>
              </>
            ) : (
              <span className="text-[10px] font-bold leading-none">v{latest.version}</span>
            )}
            {mounted && hasUpdate ? (
              <span
                className={cn(
                  "absolute size-2 rounded-full bg-primary",
                  menuTrigger ? "right-2 top-2" : "-right-0.5 -top-0.5"
                )}
              />
            ) : null}
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-w-lg overflow-hidden">
        <DialogHeader>
          <DialogTitle>
            v{latest.version} - {latest.title}
          </DialogTitle>
          <DialogDescription>{latest.date}</DialogDescription>
        </DialogHeader>
        <div className="-mr-2 max-h-[60vh] space-y-4 overflow-y-auto overscroll-contain pr-2">
          {changeTypes.map((type) => (
            <div key={type} className="space-y-2">
              <Badge variant="secondary">{LABELS[type]}</Badge>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                {groupedChanges[type]?.map((description) => (
                  <li key={`${type}-${description}`}>{description}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
