"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { trackEvent } from "@/lib/analytics";
import {
  deleteWynnbuilderBuild,
  markWynnbuilderBuildOpened,
  readWynnbuilderBuilds,
  renameWynnbuilderBuild,
  subscribeToWynnbuilderBuilds,
  type WynnbuilderBuild,
} from "@/lib/wynnbuilder-builds";

function getBuildName(build: WynnbuilderBuild): string {
  if (build.customName) return build.customName;

  const preferredNames = ["weapon", "helmet"].flatMap((slotName) => {
    const slot = build.slots.find((candidate) => candidate.slot.toLowerCase() === slotName);
    return slot?.name ? [slot.name] : [];
  });
  if (preferredNames.length > 0) return preferredNames.join(" / ");

  return `${build.hash.slice(0, 12)}${build.hash.length > 12 ? "…" : ""}`;
}

function formatImportedAt(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function WynnbuilderBuildsClient() {
  const [builds, setBuilds] = useState<WynnbuilderBuild[]>([]);
  const [editingHash, setEditingHash] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [confirmDeleteHash, setConfirmDeleteHash] = useState<string | null>(null);

  useEffect(() => {
    const refreshBuilds = () => setBuilds(readWynnbuilderBuilds());
    refreshBuilds();
    trackEvent("wynnbuilder_builds_page_viewed", {
      saved_build_count: readWynnbuilderBuilds().length,
    });
    return subscribeToWynnbuilderBuilds(refreshBuilds);
  }, []);

  const handleOpen = (build: WynnbuilderBuild) => {
    markWynnbuilderBuildOpened(build.hash);
    trackEvent("wynnbuilder_build_opened", {
      has_custom_name: Boolean(build.customName),
      version_name: build.versionName,
    });
  };

  const startRename = (build: WynnbuilderBuild) => {
    setEditingHash(build.hash);
    setDraftName(build.customName ?? "");
    setConfirmDeleteHash(null);
  };

  const finishRename = (build: WynnbuilderBuild) => {
    const nextName = draftName.trim();
    const previousName = build.customName ?? "";
    if (nextName !== previousName && renameWynnbuilderBuild(build.hash, nextName)) {
      trackEvent("wynnbuilder_build_renamed", {
        has_custom_name: Boolean(nextName),
      });
    }
    setEditingHash(null);
    setDraftName("");
  };

  const handleDelete = (build: WynnbuilderBuild) => {
    if (confirmDeleteHash !== build.hash) {
      setConfirmDeleteHash(build.hash);
      setEditingHash(null);
      return;
    }

    if (deleteWynnbuilderBuild(build.hash)) {
      trackEvent("wynnbuilder_build_deleted", {
        had_custom_name: Boolean(build.customName),
      });
    }
    setConfirmDeleteHash(null);
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-6 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-balance text-3xl font-semibold">My builds</h1>
          <p className="text-pretty text-muted-foreground">
            Builds imported on this device. Open one to refresh its market prices.
          </p>
        </div>
        <Button asChild>
          <Link href="/wynnbuilder">Import a build</Link>
        </Button>
      </div>

      {builds.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No imported builds yet</CardTitle>
            <CardDescription>
              Decode a Wynnbuilder link and it will be saved locally on this device.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href="/wynnbuilder">Go to Wynnbuilder import</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Imported builds</CardTitle>
            <CardDescription>
              Cached prices are from the last time each build was decoded.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[220px]">Build</TableHead>
                    <TableHead className="min-w-[260px]">Items</TableHead>
                    <TableHead className="min-w-[150px]">Imported</TableHead>
                    <TableHead className="min-w-[120px] text-right">Recent Low</TableHead>
                    <TableHead className="min-w-[120px] text-right">30d Avg</TableHead>
                    <TableHead className="min-w-[180px] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {builds.map((build) => {
                    const itemNames = build.slots.flatMap((slot) =>
                      slot.name ? [slot.name] : []
                    );
                    const isEditing = editingHash === build.hash;
                    const isConfirmingDelete = confirmDeleteHash === build.hash;

                    return (
                      <TableRow key={build.hash}>
                        <TableCell className="align-top">
                          {isEditing ? (
                            <form
                              className="flex min-w-[200px] gap-2"
                              onSubmit={(event) => {
                                event.preventDefault();
                                finishRename(build);
                              }}
                            >
                              <Input
                                autoFocus
                                aria-label="Build name"
                                value={draftName}
                                placeholder={getBuildName({ ...build, customName: undefined })}
                                onChange={(event) => setDraftName(event.target.value)}
                              />
                              <Button type="submit" size="sm">
                                Save
                              </Button>
                            </form>
                          ) : (
                            <>
                              <Link
                                href={`/wynnbuilder?hash=${encodeURIComponent(build.hash)}`}
                                className="font-medium hover:underline"
                                onClick={() => handleOpen(build)}
                              >
                                {getBuildName(build)}
                              </Link>
                              <div className="mt-1 text-xs text-muted-foreground">
                                {build.versionName ?? "Unknown version"}
                              </div>
                            </>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[360px] align-top text-sm text-muted-foreground">
                          {itemNames.length > 0 ? itemNames.join(", ") : "No named items"}
                        </TableCell>
                        <TableCell className="align-top text-sm text-muted-foreground">
                          {formatImportedAt(build.firstImportedAt)}
                        </TableCell>
                        <TableCell className="text-right align-top">
                          <PriceDisplay
                            price={build.totalMinPrice}
                            className="font-semibold text-price-primary"
                          />
                        </TableCell>
                        <TableCell className="text-right align-top">
                          <PriceDisplay
                            price={build.totalAvg80}
                            className="text-sm text-muted-foreground"
                            iconSize={14}
                          />
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => startRename(build)}
                            >
                              Rename
                            </Button>
                            <Button
                              type="button"
                              variant={isConfirmingDelete ? "destructive" : "ghost"}
                              size="sm"
                              className={isConfirmingDelete ? undefined : "text-destructive"}
                              onBlur={() => setConfirmDeleteHash(null)}
                              onClick={() => handleDelete(build)}
                            >
                              {isConfirmingDelete ? "Confirm delete" : "Delete"}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
