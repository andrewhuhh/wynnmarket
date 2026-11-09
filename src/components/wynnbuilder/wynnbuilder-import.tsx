"use client";

import { useCallback, useEffect, useMemo, useReducer } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { ItemIcon } from "@/components/item/item-icon";
import { cn, formatTierLabel, getItemImageUrl, getRarityTextClass } from "@/lib/utils";
import { trackEvent } from "@/lib/analytics";
import { upsertWynnbuilderBuild } from "@/lib/wynnbuilder-builds";
import { extractWynnbuilderHash } from "@/lib/wynnbuilder-hash";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

type DecodedSlot = {
  slot: string;
  kind: "normal" | "crafted" | "custom" | "empty";
  name: string | null;
  hash?: string | null;
  item?: {
    id: number;
    name: string;
    tier: number | null;
    rarity: string | null;
    type: string | null;
    icon_format: string | null;
    icon_value: string | null;
    level_min: number | null;
    level_max: number | null;
  } | null;
  listingSummary?: {
    minPrice: number | null;
    maxPrice: number | null;
    quantity: number;
    listingCount: number;
    lastListedAt: string | null;
    icon: { format: string; value: string } | null;
    itemType: string | null;
  } | null;
  avg80?: number | null;
  craftedPrice?: number | null;
  craftedComposition?: {
    recipe: {
      id: number;
      type?: string;
      materials?: Array<{
        item: string;
        amount: number;
        unitPrice?: number | null;
        totalPrice?: number | null;
      }>;
    };
    materialTiers: number[];
    ingredients: Array<{
      id: number;
      name: string;
      tier: number | null;
    }>;
  } | null;
  officialData?: unknown | null;
  source: "database" | "official" | "unmatched" | "crafted" | "custom" | "empty";
};

type DecodeResponse = {
  hash: string;
  versionId: number;
  versionName: string | null;
  slots: DecodedSlot[];
};

function getWynnbuilderInputType(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "empty";
  return /^https?:\/\//i.test(trimmed) ? "url" : "hash";
}

function getDecodeSummary(result: DecodeResponse) {
  return result.slots.reduce(
    (summary, slot) => {
      const hasPrice =
        slot.kind === "crafted"
          ? slot.craftedPrice !== null && slot.craftedPrice !== undefined
          : slot.listingSummary?.minPrice !== null && slot.listingSummary?.minPrice !== undefined;

      return {
        slot_count: summary.slot_count + 1,
        priced_slot_count: summary.priced_slot_count + (hasPrice ? 1 : 0),
        crafted_slot_count: summary.crafted_slot_count + (slot.kind === "crafted" ? 1 : 0),
        unmatched_slot_count:
          summary.unmatched_slot_count + (slot.source === "unmatched" ? 1 : 0),
      };
    },
    {
      slot_count: 0,
      priced_slot_count: 0,
      crafted_slot_count: 0,
      unmatched_slot_count: 0,
    }
  );
}

function toSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function formatTitleCase(value: string): string {
  return value
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

function normalizeItemNameForLink(name: string): string {
  return name.replace(/^refined\s+/i, "").trim();
}

function groupIngredients(
  ingredients: Array<{ id: number; name: string; tier: number | null; unitPrice?: number | null }>
) {
  const grouped = new Map<
    string,
    {
      id: number;
      name: string;
      tier: number | null;
      count: number;
      unitPrice: number | null;
      totalPrice: number | null;
    }
  >();

  ingredients.forEach((ing) => {
    const name = ing.name.trim();
    const tier = ing.tier;
    const key = `${name.toLowerCase()}::${tier ?? "none"}`;
    const unitPrice = typeof ing.unitPrice === "number" ? ing.unitPrice : null;
    const existing = grouped.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalPrice =
        existing.unitPrice === null ? null : existing.unitPrice * existing.count;
      return;
    }
    grouped.set(key, {
      id: ing.id,
      name,
      tier,
      count: 1,
      unitPrice,
      totalPrice: unitPrice === null ? null : unitPrice,
    });
  });

  return Array.from(grouped.values());
}

function CraftedCompositionDetails({
  composition,
}: {
  composition: NonNullable<DecodedSlot["craftedComposition"]>;
}) {
  return (
    <div className="mt-1 space-y-1 break-words text-xs text-muted-foreground">
      {composition.recipe.materials && composition.recipe.materials.length > 0 && (
        <div>
          <span className="font-medium">Materials:</span>
          <ul className="mt-1 list-disc space-y-0.5">
            {composition.recipe.materials.map((mat, idx) => {
              const tier = composition.materialTiers[idx];
              const tierLabel = tier !== undefined ? formatTierLabel(tier + 1) : null;
              const displayName = tierLabel ? `${mat.item} ${tierLabel}` : mat.item;
              const normalizedName = normalizeItemNameForLink(mat.item);
              const linkName = tierLabel ? `${normalizedName} ${tierLabel}` : normalizedName;

              return (
                <li
                  key={`${mat.item}:${mat.amount}:${tierLabel ?? "none"}`}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <span>
                    <span className="text-foreground">{mat.amount}x</span>{" "}
                    <Link href={`/items/${encodeURIComponent(linkName)}`} className="hover:underline">
                      {displayName}
                    </Link>
                  </span>
                  <PriceDisplay
                    price={mat.totalPrice ?? null}
                    className="text-xs text-price-primary"
                    iconSize={12}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {composition.ingredients.length > 0 && (
        <div>
          <span className="font-medium">Ingredients:</span>
          <ul className="mt-1 list-disc space-y-0.5">
            {groupIngredients(composition.ingredients).map((ing) => {
              const tierLabel = ing.tier !== null ? formatTierLabel(ing.tier) : null;
              const displayName = tierLabel ? `${ing.name} ${tierLabel}` : ing.name;
              const normalizedName = normalizeItemNameForLink(ing.name);
              const linkName = tierLabel ? `${normalizedName} ${tierLabel}` : normalizedName;

              return (
                <li
                  key={`${ing.name}-${ing.tier ?? "none"}`}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <span>
                    <span className="text-foreground">{ing.count}x</span>{" "}
                    <Link href={`/items/${encodeURIComponent(linkName)}`} className="hover:underline">
                      {displayName}
                    </Link>
                  </span>
                  <PriceDisplay
                    price={ing.totalPrice ?? null}
                    className="text-xs text-price-primary"
                    iconSize={12}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

const STORAGE_INPUT_KEY = "wynnbuilder-import-input";
const STORAGE_RESULT_KEY = "wynnbuilder-import-result";

function persistInput(value: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_INPUT_KEY, value);
  } catch (storageError) {
    console.warn("Failed to persist Wynnbuilder input:", storageError);
  }
}

function persistResult(value: DecodeResponse | null) {
  if (typeof window === "undefined") return;
  try {
    if (value) {
      window.localStorage.setItem(STORAGE_RESULT_KEY, JSON.stringify(value));
    } else {
      window.localStorage.removeItem(STORAGE_RESULT_KEY);
    }
  } catch (storageError) {
    console.warn("Failed to persist Wynnbuilder result:", storageError);
  }
}

type WynnbuilderImportPanelProps = {
  pageSlug?: string;
  compact?: boolean;
};

interface WynnbuilderImportState {
  input: string;
  result: DecodeResponse | null;
  error: string | null;
  isLoading: boolean;
  customSlug: string;
  copyStatus: "idle" | "copied" | "error";
}

type WynnbuilderImportAction = Partial<WynnbuilderImportState>;

function createInitialWynnbuilderImportState(pageSlug?: string): WynnbuilderImportState {
  return {
    input: "",
    result: null,
    error: null,
    isLoading: false,
    customSlug: pageSlug ?? "",
    copyStatus: "idle",
  };
}

function wynnbuilderImportReducer(
  state: WynnbuilderImportState,
  action: WynnbuilderImportAction
): WynnbuilderImportState {
  return { ...state, ...action };
}

function WynnbuilderImportPanel({ pageSlug, compact = false }: WynnbuilderImportPanelProps) {
  const searchParams = useSearchParams();
  const shouldReduceMotion = useReducedMotion();
  const sharedHash = useMemo(
    () => extractWynnbuilderHash(searchParams.get("hash") ?? ""),
    [searchParams]
  );
  const [state, dispatchImport] = useReducer(
    wynnbuilderImportReducer,
    pageSlug,
    createInitialWynnbuilderImportState
  );
  const { input, result, error, isLoading, customSlug, copyStatus } = state;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (sharedHash) return;
    try {
      const storedInput = window.localStorage.getItem(STORAGE_INPUT_KEY);
      if (storedInput) {
        dispatchImport({ input: storedInput });
      }
      const storedResult = window.localStorage.getItem(STORAGE_RESULT_KEY);
      if (storedResult) {
        const parsed = JSON.parse(storedResult) as DecodeResponse;
        dispatchImport({ result: parsed });
      }
    } catch (storageError) {
      console.warn("Failed to restore Wynnbuilder import state:", storageError);
    }
  }, [sharedHash]);

  useEffect(() => {
    if (!sharedHash) return;
    dispatchImport({ input: sharedHash });
    persistInput(sharedHash);
  }, [sharedHash]);

  const decodeHash = useCallback(async (hash: string, options?: {
    forceRefresh?: boolean;
    source?: string;
    inputType?: string;
  }) => {
    dispatchImport({ error: null, result: null, isLoading: true });
    persistResult(null);
    const source = options?.source ?? "manual";
    const forceRefresh = Boolean(options?.forceRefresh);
    trackEvent(
      "wynnbuilder_decode_submitted",
      {
        source,
        force_refresh: forceRefresh,
        input_type: options?.inputType ?? "hash",
      },
      { createPersonProfile: true }
    );
    try {
      const response = await fetch(
        `/api/wynnbuilder/decode?hash=${encodeURIComponent(hash)}${forceRefresh ? "&force=1" : ""}`,
        forceRefresh ? { cache: "no-store" } : undefined
      );
      const payload = (await response.json()) as DecodeResponse & {
        error?: string;
      };
      if (!response.ok || payload.error) {
        throw new Error(payload.error ?? "Unable to decode the build.");
      }
      dispatchImport({ result: payload });
      persistResult(payload);
      if (upsertWynnbuilderBuild(payload, customSlug)) {
        trackEvent("wynnbuilder_build_saved", {
          has_custom_name: Boolean(customSlug.trim()),
        });
      }
      trackEvent(
        "wynnbuilder_decode_succeeded",
        {
          source,
          force_refresh: forceRefresh,
          version_id: payload.versionId,
          ...getDecodeSummary(payload),
        },
        { createPersonProfile: true }
      );
    } catch (err) {
      trackEvent("wynnbuilder_decode_failed", {
        source,
        force_refresh: forceRefresh,
        error_type: err instanceof Error ? err.name || "decode_error" : "decode_error",
      });
      dispatchImport({
        error: err instanceof Error ? err.message : "Unable to decode the build.",
      });
    } finally {
      dispatchImport({ isLoading: false });
    }
  }, [customSlug]);

  useEffect(() => {
    if (!sharedHash) return;
    if (isLoading) return;
    if (result?.hash === sharedHash) return;
    void decodeHash(sharedHash, { source: "shared_link", inputType: "hash" });
  }, [sharedHash, result?.hash, isLoading, decodeHash]);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const hash = extractWynnbuilderHash(input);
    if (!hash) {
      dispatchImport({ error: "Paste a Wynnbuilder URL or hash to continue." });
      return;
    }

    await decodeHash(hash, { source: compact ? "dialog" : "page", inputType: getWynnbuilderInputType(input) });
  };

  const handleRefetch = async () => {
    const hash = extractWynnbuilderHash(input);
    if (!hash) {
      dispatchImport({ error: "Paste a Wynnbuilder URL or hash to continue." });
      return;
    }
    await decodeHash(hash, {
      forceRefresh: true,
      source: compact ? "dialog_refetch" : "page_refetch",
      inputType: getWynnbuilderInputType(input),
    });
  };

  const slugValue = useMemo(() => toSlug(customSlug), [customSlug]);
  const shareUrl = useMemo(() => {
    if (!result) return "";
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const path = slugValue ? `/wynnbuilder/${slugValue}` : "/wynnbuilder";
    const url = `${path}?hash=${encodeURIComponent(result.hash)}`;
    return origin ? `${origin}${url}` : url;
  }, [result, slugValue]);

  const handleCopyShare = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      trackEvent("wynnbuilder_share_copied", { has_custom_slug: Boolean(slugValue) });
      dispatchImport({ copyStatus: "copied" });
    } catch {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = shareUrl;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "absolute";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
        trackEvent("wynnbuilder_share_copied", { has_custom_slug: Boolean(slugValue) });
        dispatchImport({ copyStatus: "copied" });
      } catch {
        trackEvent("wynnbuilder_share_copy_failed", { has_custom_slug: Boolean(slugValue) });
        dispatchImport({ copyStatus: "error" });
      }
    } finally {
      window.setTimeout(() => dispatchImport({ copyStatus: "idle" }), 2000);
    }
  };

  const totals = useMemo(() => {
    if (!result) return { minPrice: null, avg80: null };
    
    let totalMinPrice = 0;
    let totalAvg80 = 0;
    let hasMinPrice = false;
    let hasAvg80 = false;

    result.slots.forEach((slot) => {
      const minPrice =
        slot.kind === "crafted"
          ? slot.craftedPrice ?? null
          : slot.listingSummary?.minPrice ?? null;
      const avg80 = slot.avg80 ?? null;

      if (minPrice !== null) {
        totalMinPrice += minPrice;
        hasMinPrice = true;
      }
      if (avg80 !== null) {
        totalAvg80 += avg80;
        hasAvg80 = true;
      }
    });

    return {
      minPrice: hasMinPrice ? totalMinPrice : null,
      avg80: hasAvg80 ? totalAvg80 : null,
    };
  }, [result]);

  return (
    <div className={cn("flex w-full flex-col", compact ? "gap-4" : "gap-6")}>
      {!sharedHash && (
        <form
          onSubmit={handleSubmit}
          className={cn(
            compact ? "space-y-3" : "space-y-4 rounded-lg border bg-card p-6"
          )}
        >
          {!compact && (
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">Decode build</h2>
              <p className="max-w-xl text-sm text-muted-foreground">
                Paste a Wynnbuilder URL or hash to price the build against market data.
              </p>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="wynnbuilder-input" className={cn(compact && "sr-only")}>
              Wynnbuilder URL or hash
            </Label>
            <Input
              id="wynnbuilder-input"
              placeholder="https://wynnbuilder.github.io/builder/#..."
              value={input}
              onChange={(event) => {
                dispatchImport({ input: event.target.value });
                persistInput(event.target.value);
              }}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={isLoading}>
              {isLoading ? "Decoding..." : "Decode build"}
            </Button>
            <Button type="button" variant="ghost" disabled={isLoading || !input.trim()} onClick={handleRefetch}>
              Refetch
            </Button>
          </div>
        </form>
      )}

      {sharedHash && error && !isLoading && (
        <div className="rounded-lg border bg-card p-6">
          <p className="text-sm text-destructive">{error}</p>
        </div>
      )}

      {isLoading && <WynnbuilderImportLoadingCard />}
      {result && (
        <WynnbuilderDecodedResultCard
          result={result}
          totals={totals}
          sharedHash={sharedHash}
          shouldReduceMotion={shouldReduceMotion}
          customSlug={customSlug}
          slugValue={slugValue}
          shareUrl={shareUrl}
          copyStatus={copyStatus}
          onCustomSlugChange={(nextCustomSlug) => dispatchImport({ customSlug: nextCustomSlug })}
          onCopyShare={handleCopyShare}
        />
      )}
    </div>
  );
}

function WynnbuilderImportLoadingCard() {
  return (
    <Card className="flex flex-col space-y-4">
      <CardHeader>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="mt-2 h-4 w-64" />
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[100px] min-w-[80px]">Slot</TableHead>
                <TableHead className="min-w-[200px] max-w-[400px]">Item</TableHead>
                <TableHead className="w-[140px] min-w-[120px] text-right">Recent Low</TableHead>
                <TableHead className="w-[140px] min-w-[120px] text-right">30d Avg</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 8 }, (_, index) => (
                <TableRow key={`loading-${index}`} className="h-auto">
                  <TableCell className="w-[100px] min-w-[80px] p-0 py-2 align-top">
                    <div className="block w-full px-2 py-2">
                      <Skeleton className="h-4 w-12" />
                    </div>
                  </TableCell>
                  <TableCell className="min-w-[200px] max-w-[400px] p-0 py-2 align-top">
                    <div className="block w-full px-2 py-2">
                      <div className="flex items-start gap-3">
                        <Skeleton className="size-10 shrink-0 rounded-sm" />
                        <div className="min-w-0 flex-1 space-y-2">
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-3 w-24" />
                        </div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="w-[140px] min-w-[120px] p-0 py-2 text-right align-top">
                    <div className="block w-full px-2 py-2">
                      <Skeleton className="ml-auto h-5 w-16" />
                    </div>
                  </TableCell>
                  <TableCell className="w-[140px] min-w-[120px] p-0 py-2 text-right align-top">
                    <div className="block w-full px-2 py-2">
                      <Skeleton className="ml-auto h-4 w-14" />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2} className="min-w-[200px] p-2 py-4 font-semibold">
                  Total
                </TableCell>
                <TableCell className="w-[140px] min-w-[120px] p-2 text-right">
                  <Skeleton className="ml-auto h-5 w-16" />
                </TableCell>
                <TableCell className="w-[140px] min-w-[120px] p-2 text-right">
                  <Skeleton className="ml-auto h-4 w-14" />
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      </CardContent>
      <CardFooter className="border-t">
        <div className="w-full space-y-3">
          <Skeleton className="h-4 w-32" />
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-3 w-48" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-4 w-40" />
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Skeleton className="h-10 flex-1" />
                <Skeleton className="h-10 w-24" />
              </div>
              <Skeleton className="h-3 w-full" />
            </div>
          </div>
        </div>
      </CardFooter>
    </Card>
  );
}

type WynnbuilderDecodedResultCardProps = {
  result: DecodeResponse;
  totals: { minPrice: number | null; avg80: number | null };
  sharedHash: string;
  shouldReduceMotion: boolean | null;
  customSlug: string;
  slugValue: string;
  shareUrl: string;
  copyStatus: "idle" | "copied" | "error";
  onCustomSlugChange: (value: string) => void;
  onCopyShare: () => void;
};

function WynnbuilderDecodedResultCard({
  result,
  totals,
  sharedHash,
  shouldReduceMotion,
  customSlug,
  slugValue,
  shareUrl,
  copyStatus,
  onCustomSlugChange,
  onCopyShare,
}: WynnbuilderDecodedResultCardProps) {
  return (
    <motion.div
      initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, ...(shouldReduceMotion ? {} : { y: 0 }) }}
      transition={{ duration: 0.2, ease: "easeOut" }}
    >
      <Card className="flex flex-col space-y-4">
        <CardHeader>
          {sharedHash && (
            <div className="mb-4 flex flex-row items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/30 p-3">
              <p className="text-sm text-muted-foreground">
                Viewing a shared build. Want to decode your own?
              </p>
              <Button asChild variant="default">
                <Link href="/">Take me there</Link>
              </Button>
            </div>
          )}
          <CardTitle className="text-lg">Decoded items</CardTitle>
          <CardDescription>
            Wynncraft version:{" "}
            <span className="font-medium text-foreground">
              {result.versionName ?? `ID ${result.versionId}`}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[100px] min-w-[80px]">Slot</TableHead>
                  <TableHead className="min-w-[200px] max-w-[400px]">Item</TableHead>
                  <TableHead className="w-[140px] min-w-[120px] text-right">Recent Low</TableHead>
                  <TableHead className="w-[140px] min-w-[120px] text-right">30d Avg</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.slots.map((slot) => (
                  <WynnbuilderDecodedSlotRow key={`${result.hash}-${slot.slot}`} slot={slot} />
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2} className="min-w-[200px] p-2 py-4 font-semibold">
                    Total
                  </TableCell>
                  <TableCell className="w-[140px] min-w-[120px] p-2 text-right">
                    <PriceDisplay price={totals.minPrice} className="font-semibold text-price-primary" />
                  </TableCell>
                  <TableCell className="w-[140px] min-w-[120px] p-2 text-right">
                    <PriceDisplay
                      price={totals.avg80}
                      className="text-sm text-muted-foreground"
                      iconSize={14}
                    />
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
        <WynnbuilderShareControls
          customSlug={customSlug}
          slugValue={slugValue}
          shareUrl={shareUrl}
          copyStatus={copyStatus}
          onCustomSlugChange={onCustomSlugChange}
          onCopyShare={onCopyShare}
        />
      </Card>
    </motion.div>
  );
}

function WynnbuilderDecodedSlotRow({ slot }: { slot: DecodedSlot }) {
  const icon =
    slot.item?.icon_format && slot.item?.icon_value
      ? { format: slot.item.icon_format, value: slot.item.icon_value }
      : null;
  const imageUrl = getItemImageUrl(icon, slot.item?.name ?? slot.name ?? "");
  const minPrice =
    slot.kind === "crafted" ? slot.craftedPrice ?? null : slot.listingSummary?.minPrice ?? null;
  const avg80 = slot.avg80 ?? null;
  const officialData =
    slot.officialData && typeof slot.officialData === "object"
      ? (slot.officialData as {
          restrictions?: string;
          craftable?: string[];
          dropMeta?: { name?: string; type?: string; coordinates?: [number, number, number] };
          rarity?: string;
        })
      : null;
  const isUntradable = officialData?.restrictions === "untradable";
  const rawRarity = slot.item?.rarity ?? officialData?.rarity ?? null;
  const rarity = rawRarity
    ? rawRarity.charAt(0).toUpperCase() + rawRarity.slice(1).toLowerCase()
    : null;
  const rarityClass = getRarityTextClass(rarity, "text-muted-foreground");
  const rowHref =
    slot.name && slot.kind !== "crafted" && !isUntradable
      ? `/items/${encodeURIComponent(slot.name)}`
      : null;
  const hasPricing = minPrice !== null || avg80 !== null;
  const isCraftable = Array.isArray(officialData?.craftable) && officialData.craftable.length > 0;
  const dropMeta = officialData?.dropMeta;
  const shouldShowDropLocation = !hasPricing && !isCraftable && Boolean(dropMeta?.name);
  const cellClassName = "block w-full px-2 py-2";

  return (
    <TableRow className="h-auto">
      <TableCell className="w-[100px] min-w-[80px] p-0 py-2 align-top font-medium">
        <div className={cellClassName}>{slot.slot}</div>
      </TableCell>
      <TableCell className="min-w-[200px] max-w-[400px] p-0 py-2 align-top">
        <div className={cellClassName}>
          <div className="flex items-start gap-3">
            <ItemIcon
              src={imageUrl}
              alt={slot.name ?? slot.slot}
              size="size-10"
              className="shrink-0"
            />
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="break-words font-medium">
                {rowHref ? (
                  <Link href={rowHref} className="hover:underline">
                    {slot.name ?? "-"}
                  </Link>
                ) : (
                  slot.name ?? "-"
                )}
              </div>
              {(rarity || isUntradable) && (
                <div className="mt-1 flex flex-wrap items-center gap-1 text-xs">
                  {rarity && <span className={rarityClass}>{rarity}</span>}
                  {isUntradable && (
                    <Badge
                      variant="secondary"
                      className="h-5 bg-destructive/10 px-1.5 text-[10px] text-destructive"
                    >
                      Untradable
                    </Badge>
                  )}
                </div>
              )}
              {shouldShowDropLocation && dropMeta?.name && (
                <div className="mt-1 break-words text-xs text-muted-foreground">
                  Drop: {dropMeta.name}
                  {dropMeta.type ? ` (${formatTitleCase(dropMeta.type)})` : ""}
                  {dropMeta.coordinates && (
                    <span className="ml-1">
                      [{dropMeta.coordinates[0]}, {dropMeta.coordinates[1]}, {dropMeta.coordinates[2]}]
                    </span>
                  )}
                </div>
              )}
              {slot.craftedComposition && (
                <CraftedCompositionDetails composition={slot.craftedComposition} />
              )}
              {slot.hash && (
                <div className="mt-1">
                  {slot.kind === "crafted" && slot.hash.startsWith("CR-") ? (
                    <a
                      href={`https://wynnbuilder.github.io/crafter/#${slot.hash.slice(3)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block truncate text-xs text-muted-foreground underline hover:text-foreground"
                      onClick={(event) => event.stopPropagation()}
                    >
                      View on WynnCrafter
                    </a>
                  ) : (
                    <div className="truncate text-xs text-muted-foreground">{slot.hash}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </TableCell>
      <TableCell className="w-[140px] min-w-[120px] p-0 py-2 text-right align-top">
        <div className={cellClassName}>
          <PriceDisplay price={minPrice} className="font-semibold text-price-primary" />
          {slot.kind === "crafted" && minPrice !== null && (
            <p className="text-xs text-muted-foreground">Recipe sum</p>
          )}
        </div>
      </TableCell>
      <TableCell className="w-[140px] min-w-[120px] p-0 py-2 text-right align-top">
        <div className={cellClassName}>
          <PriceDisplay price={avg80} className="text-sm text-muted-foreground" iconSize={14} />
        </div>
      </TableCell>
    </TableRow>
  );
}

type WynnbuilderShareControlsProps = {
  customSlug: string;
  slugValue: string;
  shareUrl: string;
  copyStatus: "idle" | "copied" | "error";
  onCustomSlugChange: (value: string) => void;
  onCopyShare: () => void;
};

function WynnbuilderShareControls({
  customSlug,
  slugValue,
  shareUrl,
  copyStatus,
  onCustomSlugChange,
  onCopyShare,
}: WynnbuilderShareControlsProps) {
  return (
    <CardFooter className="border-t">
      <div className="w-full space-y-3">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">Share link</h3>
          <p className="text-pretty text-sm text-muted-foreground">
            Create a custom page link so others can load this build instantly.
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="wynnbuilder-slug">Custom page link (optional)</Label>
            <Input
              id="wynnbuilder-slug"
              placeholder="my-build-name"
              value={customSlug}
              onChange={(event) => onCustomSlugChange(event.target.value)}
            />
            <p className="text-pretty text-xs text-muted-foreground">
              {customSlug ? `Link slug: ${slugValue || "your-build"}` : "Use letters, numbers, and hyphens."}
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="wynnbuilder-share-url">Shareable page link</Label>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input id="wynnbuilder-share-url" readOnly value={shareUrl} />
              <Button type="button" onClick={onCopyShare} disabled={!shareUrl}>
                {copyStatus === "copied"
                  ? "Copied"
                  : copyStatus === "error"
                    ? "Copy failed"
                    : "Copy link"}
              </Button>
            </div>
            <p
              className={cn(
                "text-pretty text-xs",
                copyStatus === "error" ? "text-destructive" : "text-muted-foreground"
              )}
            >
              {copyStatus === "error"
                ? "Copy failed. Select the link and copy it manually."
                : "Share this link to open the same decoded build."}
            </p>
          </div>
        </div>
      </div>
    </CardFooter>
  );
}

type WynnbuilderImportProps = {
  pageSlug?: string;
};

export function WynnbuilderImport({ pageSlug }: WynnbuilderImportProps) {
  const displaySlug = pageSlug?.replace(/-/g, " ");
  const title = pageSlug ? `Wynnbuilder Import: ${displaySlug}` : "Wynnbuilder Import";
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 py-10">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-balance text-3xl font-semibold">{title}</h1>
          <Button asChild variant="outline">
            <Link href="/wynnbuilder/builds">View imported builds</Link>
          </Button>
        </div>
        <p className="text-pretty text-muted-foreground">
          Paste a Wynnbuilder share link to decode the build and map items to market prices.
        </p>
      </div>
      <WynnbuilderImportPanel pageSlug={pageSlug} />
    </div>
  );
}

export function WynnbuilderImportDialogContent() {
  return <WynnbuilderImportPanel compact />;
}
