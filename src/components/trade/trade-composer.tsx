"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronDown, Lock } from "lucide-react";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteList,
} from "@/components/ui/autocomplete";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ItemIcon } from "@/components/item/item-icon";
import { PriceDisplay } from "@/components/shared/price/price-display";
import { WynnItemTooltip } from "@/components/trade/wynn-item-tooltip";
import {
  fetchTradeItem,
  getAccessToken,
  parseEmeraldPriceInput,
  TRADE_PRICE_MODE_SHORT_LABELS,
  type TradeResolvedItem,
} from "@/components/trade/trade-utils";
import { getTradeSuggestedPrice } from "@/lib/trade-suggested-price";
import { parseDisplayedStatValue } from "@/app/items/[name]/components/stat-input-utils";
import { isAscendedItemName } from "@/lib/ascended-items";
import { requestAuthDialog, signInEnabled } from "@/lib/auth-dialog-events";
import { platformSignInEnabled } from "@/lib/platform-sign-in";
import { trackEvent } from "@/lib/analytics";
import { supabaseBrowser } from "@/lib/supabase-client";
import type { Item } from "@/lib/supabase";
import {
  computeStatRollPercent,
  formatTradeStatDisplayName,
  getTradeCreateAccessState,
  getRollableIdentificationKeys,
  inferTradeStatUnit,
  isGearTypeString,
  TRADE_MAX_PRICE,
  TRADE_NOTE_MAX,
  TRADE_PRICE_MODES,
  validateDiscordHandle,
  type TradePriceMode,
  type TradeSide,
  type TradeStatRoll,
} from "@/lib/trade-board";
import { useWynncraftConnection } from "@/lib/wynncraft-connection-client";
import { cn, getItemImageUrl, getRarityBorderClass, getRarityTextClass, getRollClass } from "@/lib/utils";

const SEARCH_DEBOUNCE_MS = 250;
const MIN_SEARCH_CHARS = 2;
const SHINY_STAT_MAX = 48;

interface RollableStat {
  apiName: string;
  label: string;
  unit: string;
  suffix: string;
  min: number;
  max: number;
  /** API-ordered roll bounds: rollMax is the best possible roll, even for
   * negative-only stats (e.g. spell costs where -78 beats -18). */
  rollMin: number;
  rollMax: number;
}

interface FixedStat {
  apiName: string;
  label: string;
  value: number;
  suffix: string;
}

function getStatSuffix(apiName: string, unit: string): string {
  if (apiName === "lifeSteal" || apiName === "manaSteal") return "/3s";
  if (apiName === "manaRegen") return "/5s";
  if (unit === "TIER") return " tier";
  if (unit === "PERCENT") return "%";
  return "";
}

function getStatBounds(officialData: TradeResolvedItem["official_data"]): {
  rollable: RollableStat[];
  fixed: FixedStat[];
} {
  const identifications = officialData?.identifications ?? {};
  const rollableKeys = new Set(getRollableIdentificationKeys(officialData ?? null));
  const rollable: RollableStat[] = [];
  const fixed: FixedStat[] = [];

  for (const [apiName, identification] of Object.entries(identifications)) {
    const unit = inferTradeStatUnit(apiName);
    const label = formatTradeStatDisplayName(apiName.replace(/^raw(?=[A-Z])/, ""));
    const suffix = getStatSuffix(apiName, unit);

    if (rollableKeys.has(apiName) && typeof identification === "object" && identification) {
      const { min, max } = identification;
      if (typeof min === "number" && typeof max === "number") {
        rollable.push({
          apiName,
          label,
          unit,
          suffix,
          min: Math.min(min, max),
          max: Math.max(min, max),
          rollMin: min,
          rollMax: max,
        });
      }
      continue;
    }

    const fixedValue =
      typeof identification === "number"
        ? identification
        : typeof identification?.raw === "number"
          ? identification.raw
          : typeof identification?.min === "number"
            ? identification.min
            : null;
    if (fixedValue !== null) {
      fixed.push({ apiName, label, value: fixedValue, suffix });
    }
  }

  return { rollable, fixed };
}

interface StatInputResult {
  rolls: TradeStatRoll[];
  invalidKeys: string[];
}

function buildStatRolls(
  rollable: RollableStat[],
  statValues: Record<string, string>
): StatInputResult {
  const rolls: TradeStatRoll[] = [];
  const invalidKeys: string[] = [];

  for (const stat of rollable) {
    const raw = statValues[stat.apiName]?.trim();
    if (!raw) continue;

    const value = parseDisplayedStatValue(raw, { apiName: stat.apiName, unit: stat.unit });
    if (value === null || value < stat.min || value > stat.max) {
      invalidKeys.push(stat.apiName);
      continue;
    }

    // Same formula as the server (`validateAndBuildStatRolls`): rollMin/rollMax
    // keep the API's quality ordering so inverted stats like spell costs work.
    const rollPercent = computeStatRollPercent(value, stat.rollMin, stat.rollMax);
    rolls.push({
      apiName: stat.apiName,
      displayName: formatTradeStatDisplayName(stat.apiName),
      value,
      rollPercent,
      unit: stat.unit,
    });
  }

  return { rolls, invalidKeys };
}

function AscendedBadge() {
  return (
    <span className="rounded bg-fuchsia-500/15 px-1.5 text-[10px] font-semibold leading-4 text-fuchsia-400">
      ASCENDED
    </span>
  );
}

function GateCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex justify-center py-16">
      <div className="w-full max-w-md space-y-4 rounded-lg border bg-card p-6 text-center">
        {children}
      </div>
    </div>
  );
}

export function TradeComposer() {
  const router = useRouter();
  const { authStatus, connection } = useWynncraftConnection();

  const [side, setSide] = useState<TradeSide>("sell");
  const [selectedItem, setSelectedItem] = useState<TradeResolvedItem | null>(null);
  const [itemLoading, setItemLoading] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [suggestions, setSuggestions] = useState<Item[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [unidentified, setUnidentified] = useState(false);
  const [statValues, setStatValues] = useState<Record<string, string>>({});
  const [shinyStat, setShinyStat] = useState("");
  const [rerollCount, setRerollCount] = useState("");
  const [amount, setAmount] = useState("1");
  const [priceInput, setPriceInput] = useState("");
  const [priceMode, setPriceMode] = useState<TradePriceMode>("fixed");
  const [contactIngame, setContactIngame] = useState(true);
  const [discordInput, setDiscordInput] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<React.ReactNode>(null);
  const [connectionRequired, setConnectionRequired] = useState(false);
  const [isLinking, setIsLinking] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const trackedEntryRef = useRef(false);

  useEffect(() => {
    const access = getTradeCreateAccessState(authStatus, Boolean(connection));
    if (access === "loading" || trackedEntryRef.current) return;

    trackedEntryRef.current = true;
    trackEvent("trade_listing_create_started", { access });
  }, [authStatus, connection]);

  // Debounced item suggestions.
  useEffect(() => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => {
      const trimmed = searchInput.trim();
      if (trimmed.length < MIN_SEARCH_CHARS) {
        setSuggestions([]);
        setSuggestionsLoading(false);
        return;
      }

      setSuggestionsLoading(true);
      fetch(`/api/items?search=${encodeURIComponent(trimmed)}`, { signal: controller.signal })
        .then((response) => (response.ok ? (response.json() as Promise<Item[]>) : []))
        .then((items) => {
          setSuggestions(Array.isArray(items) ? items.slice(0, 8) : []);
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === "AbortError") return;
          setSuggestions([]);
        })
        .finally(() => {
          setSuggestionsLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      controller.abort();
      window.clearTimeout(timeoutId);
    };
  }, [searchInput]);

  const isGear = selectedItem
    ? isGearTypeString(selectedItem.official_data?.type ?? selectedItem.type)
    : false;
  const { rollable, fixed } = useMemo(
    () => getStatBounds(selectedItem?.official_data ?? null),
    [selectedItem]
  );
  const statsEnabled = side === "sell" && isGear && !unidentified;
  const { rolls: previewRolls, invalidKeys } = useMemo(
    () => (statsEnabled ? buildStatRolls(rollable, statValues) : { rolls: [], invalidKeys: [] }),
    [statsEnabled, rollable, statValues]
  );

  const parsedPrice = priceMode === "offers" ? null : parseEmeraldPriceInput(priceInput);
  const suggestion = selectedItem
    ? getTradeSuggestedPrice(
        {
          avg_30d: selectedItem.avg_30d,
          suggested_price: null,
          suggested_price_source: null,
          unidentified: side === "sell" && isGear ? unidentified : false,
          stat_rolls: statsEnabled && invalidKeys.length === 0 ? previewRolls : null,
          reroll_count:
            side === "sell" && isGear ? Number.parseInt(rerollCount, 10) || null : null,
          shiny_stat: side === "sell" && isGear ? shinyStat.trim() || null : null,
        },
        selectedItem.price_model
      )
    : null;
  const suggestedLabel = "Suggested price";
  const priceTooHigh = parsedPrice !== null && parsedPrice > TRADE_MAX_PRICE;
  const parsedAmount = Number.parseInt(amount, 10);
  const amountValid = isGear || (Number.isFinite(parsedAmount) && parsedAmount >= 1);
  const trimmedDiscord = discordInput.trim();
  const discordValid = !trimmedDiscord || validateDiscordHandle(trimmedDiscord) !== null;
  const contactValid = contactIngame || (trimmedDiscord.length > 0 && discordValid);

  const canSubmit =
    selectedItem !== null &&
    !itemLoading &&
    !submitting &&
    invalidKeys.length === 0 &&
    (priceMode === "offers" || (parsedPrice !== null && !priceTooHigh)) &&
    amountValid &&
    discordValid &&
    contactValid;

  async function handleSelectItem(item: Item) {
    setSearchInput(item.name);
    setStatValues({});
    setItemLoading(true);
    const resolved = await fetchTradeItem(item.name);
    setItemLoading(false);
    if (!resolved) {
      toast.error("Could not load item data.");
      return;
    }
    setSelectedItem(resolved);
    trackEvent("trade_listing_item_selected", { item_name: resolved.display_name, side });
  }

  async function connectWynncraft() {
    if (!supabaseBrowser) return;
    setIsLinking(true);
    try {
      const token = await getAccessToken();
      if (!token) {
        requestAuthDialog("trade_new");
        return;
      }
      const response = await fetch("/api/wynncraft/oauth/start", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ returnTo: "/trade/new" }),
      });
      const payload = (await response.json().catch(() => null)) as {
        url?: unknown;
        error?: unknown;
      } | null;
      if (!response.ok || typeof payload?.url !== "string") {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Could not start Wynncraft authorization."
        );
      }
      window.location.href = payload.url;
    } catch (error) {
      toast.error("Could not start Wynncraft linking", {
        description: error instanceof Error ? error.message : undefined,
      });
      setIsLinking(false);
    }
  }

  async function handleSubmit() {
    if (!selectedItem || !canSubmit) return;
    setFormError(null);
    setSubmitting(true);

    const token = await getAccessToken();
    if (!token) {
      setSubmitting(false);
      requestAuthDialog("trade_new");
      return;
    }

    const parsedReroll = Number.parseInt(rerollCount, 10);
    const payload = {
      side,
      itemName: selectedItem.display_name,
      amount: isGear ? 1 : parsedAmount,
      unidentified: side === "sell" && isGear ? unidentified : false,
      shinyStat:
        side === "sell" && isGear && shinyStat.trim()
          ? shinyStat.trim().slice(0, SHINY_STAT_MAX)
          : null,
      rerollCount:
        side === "sell" && isGear && Number.isFinite(parsedReroll) && parsedReroll > 0
          ? Math.min(50, parsedReroll)
          : null,
      statValues: statsEnabled ? statValues : {},
      price: parsedPrice,
      priceMode,
      contactIngame,
      contactDiscord: trimmedDiscord ? validateDiscordHandle(trimmedDiscord) : null,
      note: note.trim() || null,
    };

    try {
      const response = await fetch("/api/trade/listings", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      const body = (await response.json().catch(() => null)) as {
        listing?: { id: string };
        error?: string;
        retryAfterSeconds?: number;
      } | null;

      if (!response.ok) {
        const reason =
          response.status === 409
            ? "cap_reached"
            : response.status === 403
              ? "connection_required"
              : response.status === 429
                ? "rate_limited"
                : response.status === 401
                  ? "unauthenticated"
                  : "validation";
        trackEvent("trade_listing_create_failed", { reason, status: response.status });

        if (response.status === 403) {
          setConnectionRequired(true);
        } else if (response.status === 409) {
          setFormError(
            <>
              10 active listings max —{" "}
              <Link href="/trade?tab=mine" className="underline underline-offset-2">
                manage yours
              </Link>
              .
            </>
          );
        } else if (response.status === 429) {
          const minutes = Math.ceil((body?.retryAfterSeconds ?? 3600) / 60);
          setFormError(`Posting too fast — try again in ~${minutes}m.`);
        } else if (response.status === 401) {
          requestAuthDialog("trade_new");
        } else {
          setFormError(body?.error ?? "Failed to create listing.");
        }
        return;
      }

      trackEvent("trade_listing_created", {
        side,
        price_mode: priceMode,
        has_discord: Boolean(payload.contactDiscord),
        unidentified: payload.unidentified,
      });
      toast.success("Listing posted");
      const listingId = body?.listing?.id;
      router.push(listingId ? `/trade/listing/${listingId}` : "/trade?tab=mine");
    } catch {
      trackEvent("trade_listing_create_failed", { reason: "network" });
      setFormError("Failed to create listing.");
    } finally {
      setSubmitting(false);
    }
  }

  if (authStatus === "loading") {
    return (
      <GateCard>
        <Skeleton className="mx-auto h-5 w-48" />
        <Skeleton className="mx-auto h-9 w-32" />
      </GateCard>
    );
  }

  if (authStatus === "signed-out") {
    return (
      <GateCard>
        <p className="text-sm text-muted-foreground">
          {signInEnabled ? "Sign in to post a listing." : "Posting listings isn't available yet."}
        </p>
        {signInEnabled ? (
          <Button type="button" onClick={() => requestAuthDialog("trade_new")}>
            Sign in/up
          </Button>
        ) : null}
      </GateCard>
    );
  }

  if (platformSignInEnabled && (!connection || connectionRequired)) {
    return (
      <GateCard>
        <p className="text-sm text-muted-foreground">We couldn&apos;t load your player. Sign in again to post.</p>
        <Button type="button" onClick={() => requestAuthDialog("trade_new")}>
          Sign in/up
        </Button>
      </GateCard>
    );
  }

  if (!connection || connectionRequired) {
    return (
      <GateCard>
        <p className="text-sm text-muted-foreground">Verify your Wynncraft account to post.</p>
        <Button type="button" disabled={isLinking} onClick={() => void connectWynncraft()}>
          {isLinking ? "Connecting..." : "Connect Wynncraft"}
        </Button>
      </GateCard>
    );
  }

  const preview = selectedItem ? (
    <WynnItemTooltip
      officialData={selectedItem.official_data}
      displayName={selectedItem.display_name}
      rarity={selectedItem.rarity}
      statRolls={previewRolls}
      unidentified={side === "sell" && isGear ? unidentified : false}
      shinyStat={side === "sell" && isGear ? shinyStat.trim() || null : null}
      rerollCount={
        side === "sell" && isGear ? Number.parseInt(rerollCount, 10) || null : null
      }
      iconUrl={selectedItem.icon_url}
      showIcon
    />
  ) : (
    <div className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
      Pick an item to preview it.
    </div>
  );

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="min-w-0 space-y-6">
        {/* 1. Side */}
        <div className="space-y-2">
          <Label>Side</Label>
          <div className="flex gap-1.5">
            <Button
              type="button"
              variant={side === "sell" ? "default" : "outline"}
              onClick={() => setSide("sell")}
            >
              Sell
            </Button>
            <Button
              type="button"
              variant={side === "buy" ? "default" : "outline"}
              onClick={() => setSide("buy")}
            >
              Buy
            </Button>
          </div>
        </div>

        {/* 2. Item */}
        <div className="space-y-2">
          <Label htmlFor="trade-item-search">Item</Label>
          <Autocomplete
            items={suggestions}
            filter={null}
            itemToStringValue={(item) => (item as Item).name}
            value={searchInput}
            onValueChange={(value) => setSearchInput(typeof value === "string" ? value : "")}
          >
            <AutocompleteInput
              id="trade-item-search"
              placeholder="Search items..."
              autoComplete="off"
            />
            <AutocompleteContent>
              <AutocompleteEmpty>
                {suggestionsLoading ? "Searching..." : "No items found."}
              </AutocompleteEmpty>
              <AutocompleteList className="divide-y divide-border/50">
                {suggestions.map((item) => (
                  <ComposerSuggestionRow
                    key={item.id}
                    item={item}
                    onSelect={(selected) => void handleSelectItem(selected)}
                  />
                ))}
              </AutocompleteList>
            </AutocompleteContent>
          </Autocomplete>
          {selectedItem ? (
            <div className="flex items-center gap-2 text-sm">
              <ItemIcon
                src={selectedItem.icon_url}
                alt={selectedItem.display_name}
                size="size-6"
                className={cn("rounded-sm border p-0.5", getRarityBorderClass(selectedItem.rarity))}
              />
              <span className={cn("font-medium", getRarityTextClass(selectedItem.rarity))}>
                {selectedItem.display_name}
              </span>
              {isAscendedItemName(selectedItem.name) ? <AscendedBadge /> : null}
              {itemLoading ? (
                <span className="text-xs text-muted-foreground">Loading...</span>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* 3. Gear details / amount */}
        {selectedItem && side === "sell" && isGear ? (
          <div className="space-y-4">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={unidentified}
                onCheckedChange={(checked) => setUnidentified(checked === true)}
              />
              Unidentified
            </label>

            {!unidentified && rollable.length > 0 ? (
              <div className="space-y-2">
                <Label>Stats</Label>
                <div className="space-y-2">
                  {rollable.map((stat) => {
                    const value = statValues[stat.apiName] ?? "";
                    const invalid = invalidKeys.includes(stat.apiName);
                    const roll = previewRolls.find((entry) => entry.apiName === stat.apiName);
                    return (
                      <div
                        key={stat.apiName}
                        className="grid grid-cols-[minmax(0,1fr)_minmax(0,9rem)_3.5rem] items-center gap-3"
                      >
                        <Label
                          htmlFor={`trade-stat-${stat.apiName}`}
                          className="min-w-0 truncate text-sm font-normal"
                        >
                          {stat.label}
                        </Label>
                        <div
                          className={cn(
                            "flex h-8 min-w-0 items-center rounded-md border border-border bg-transparent px-3 shadow-xs transition-[color,box-shadow] focus-within:border-ring focus-within:ring-ring/50 focus-within:ring-[3px] dark:bg-input/30",
                            invalid &&
                              "border-destructive/70 bg-destructive/5 focus-within:border-destructive focus-within:ring-destructive/20 dark:bg-destructive/10"
                          )}
                        >
                          <Input
                            id={`trade-stat-${stat.apiName}`}
                            aria-invalid={invalid}
                            placeholder={`${stat.min} to ${stat.max}`}
                            value={value}
                            onChange={(event) =>
                              setStatValues((current) => ({
                                ...current,
                                [stat.apiName]: event.target.value,
                              }))
                            }
                            variant="inline"
                            className="h-full px-0 text-left tabular-nums"
                          />
                          {stat.suffix ? (
                            <span className="ml-1 whitespace-nowrap text-xs text-muted-foreground">
                              {stat.suffix.trim()}
                            </span>
                          ) : null}
                        </div>
                        <span
                          className={cn(
                            "text-right text-xs font-semibold tabular-nums",
                            invalid
                              ? "text-destructive"
                              : roll?.rollPercent !== null && roll !== undefined
                                ? getRollClass(roll.rollPercent ?? 0)
                                : "text-muted-foreground"
                          )}
                        >
                          {invalid
                            ? "!"
                            : roll?.rollPercent !== undefined && roll?.rollPercent !== null
                              ? `${Math.round(roll.rollPercent)}%`
                              : "–"}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {invalidKeys.length > 0 ? (
                  <p className="text-xs text-destructive">
                    Fix out-of-range values before posting.
                  </p>
                ) : null}
              </div>
            ) : null}

            {!unidentified && fixed.length > 0 ? (
              <div className="space-y-1">
                <Label className="text-muted-foreground">Fixed</Label>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {fixed.map((stat) => (
                    <span key={stat.apiName} className="inline-flex items-center gap-1 tabular-nums">
                      <Lock className="size-2.5" />
                      {stat.value > 0 ? "+" : ""}
                      {stat.value}
                      {stat.suffix.trim()} {stat.label}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="trade-shiny">Shiny stat</Label>
                <Input
                  id="trade-shiny"
                  placeholder="e.g. Raids Won (optional)"
                  maxLength={SHINY_STAT_MAX}
                  value={shinyStat}
                  onChange={(event) => setShinyStat(event.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="trade-rerolls">Rerolls</Label>
                <Input
                  id="trade-rerolls"
                  type="number"
                  min={0}
                  max={50}
                  placeholder="0"
                  value={rerollCount}
                  onChange={(event) => setRerollCount(event.target.value)}
                  className="tabular-nums"
                />
              </div>
            </div>
          </div>
        ) : null}

        {selectedItem && !isGear ? (
          <div className="space-y-2">
            <Label htmlFor="trade-amount">Amount</Label>
            <Input
              id="trade-amount"
              type="number"
              min={1}
              value={amount}
              aria-invalid={!amountValid}
              onChange={(event) => setAmount(event.target.value)}
              className="w-28 tabular-nums"
            />
          </div>
        ) : null}

        {/* 4. Price */}
        <div className="space-y-2">
          <Label htmlFor="trade-price">Price</Label>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex gap-1.5">
              {TRADE_PRICE_MODES.map((mode) => (
                <Button
                  key={mode}
                  type="button"
                  size="sm"
                  variant={priceMode === mode ? "default" : "outline"}
                  onClick={() => setPriceMode(mode)}
                >
                  {TRADE_PRICE_MODE_SHORT_LABELS[mode]}
                </Button>
              ))}
            </div>
            <Input
              id="trade-price"
              placeholder="2.5stx / 90le / 12eb / 500e"
              disabled={priceMode === "offers"}
              value={priceInput}
              aria-invalid={priceMode !== "offers" && priceInput.trim() !== "" && parsedPrice === null}
              onChange={(event) => setPriceInput(event.target.value)}
              className="w-56 tabular-nums"
            />
            {priceMode !== "offers" && parsedPrice !== null ? (
              <span className="text-sm text-muted-foreground">
                = <PriceDisplay price={parsedPrice} iconSize={14} className="text-sm" />
              </span>
            ) : null}
          </div>
          {priceTooHigh ? (
            <p className="text-xs text-destructive">Max price is 100stx.</p>
          ) : null}
          {suggestion ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span>{suggestedLabel}</span>
              <PriceDisplay price={suggestion.price} iconSize={14} className="text-sm" copyable />
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={priceMode === "offers"}
                onClick={() => setPriceInput(String(suggestion.price))}
              >
                Use
              </Button>
            </div>
          ) : null}
        </div>

        {/* 5. Contact */}
        <div className="space-y-2">
          <Label>Contact</Label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={contactIngame}
              onCheckedChange={(checked) => setContactIngame(checked === true)}
            />
            In-game <span className="text-muted-foreground">({connection.username})</span>
          </label>
          <Input
            placeholder="Discord handle (optional)"
            maxLength={40}
            value={discordInput}
            aria-invalid={!discordValid}
            onChange={(event) => setDiscordInput(event.target.value)}
            className="max-w-xs"
          />
          {!discordValid ? (
            <p className="text-xs text-destructive">Discord handle looks invalid.</p>
          ) : null}
          {!contactValid ? (
            <p className="text-xs text-destructive">Provide at least one contact method.</p>
          ) : null}
        </div>

        {/* 6. Note */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="trade-note">Note</Label>
            <span className="text-xs text-muted-foreground tabular-nums">
              {note.length}/{TRADE_NOTE_MAX}
            </span>
          </div>
          <Textarea
            id="trade-note"
            rows={3}
            maxLength={TRADE_NOTE_MAX}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </div>

        {/* Mobile preview */}
        <Collapsible open={previewOpen} onOpenChange={setPreviewOpen} className="lg:hidden">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-sm"
            >
              Preview
              <ChevronDown
                className={cn("size-4 text-muted-foreground transition-transform", previewOpen && "rotate-180")}
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="flex justify-center pt-3">{preview}</div>
          </CollapsibleContent>
        </Collapsible>

        {formError ? <p className="text-sm text-destructive">{formError}</p> : null}

        <Button type="button" disabled={!canSubmit} onClick={() => void handleSubmit()}>
          {submitting ? "Posting..." : "Post listing"}
        </Button>
      </div>

      <div className="hidden lg:block">
        <div className="sticky top-[calc(var(--announcement-height)+1.5rem)]">{preview}</div>
      </div>
    </div>
  );
}

function ComposerSuggestionRow({
  item,
  onSelect,
}: {
  item: Item;
  onSelect: (item: Item) => void;
}) {
  const icon =
    item.icon_format && item.icon_value
      ? { format: item.icon_format, value: item.icon_value }
      : null;
  const imageUrl = getItemImageUrl(icon, item.name);
  const description = [
    item.rarity && item.rarity.toLowerCase() !== "normal" ? item.rarity : null,
    item.type,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <AutocompleteItem
      value={item}
      onClick={() => onSelect(item)}
      className="flex cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors"
    >
      <div className="flex min-w-0 items-center gap-3">
        <ItemIcon
          src={imageUrl}
          alt={item.name}
          size="size-8"
          className={cn("rounded-sm border bg-muted/40 p-0.5", getRarityBorderClass(item.rarity))}
        />
        <div className="min-w-0 leading-tight">
          <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-foreground">
            <span className="min-w-0 truncate">{item.name}</span>
            {isAscendedItemName(item.name) ? <AscendedBadge /> : null}
          </span>
          {description ? (
            <span
              className={cn(
                "mt-0.5 block min-w-0 truncate text-xs font-medium",
                getRarityTextClass(item.rarity, "text-muted-foreground")
              )}
            >
              {description}
            </span>
          ) : null}
        </div>
      </div>
    </AutocompleteItem>
  );
}
