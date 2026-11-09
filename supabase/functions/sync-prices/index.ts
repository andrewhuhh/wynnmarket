// react-doctor-disable-file deslop/unused-file -- Supabase Edge Function deployment entrypoint, invoked by Supabase rather than the Next.js import graph.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fetchItemListings, fetchListingsPage, listingKey, type SyncListing as Listing } from "../_shared/wynnventory.ts";

const WYNNVENTORY_API_KEY = Deno.env.get("WYNNVENTORY_API_KEY") || "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const GLOBAL_PAGE_SIZE = 200;
const MAX_GLOBAL_PAGES = 4;
const GLOBAL_OVERLAP_MS = 15 * 60 * 1000;
const ITEM_PAGE_SIZE = 50;
const MAX_ITEM_PAGES = 4;
const ITEM_LISTING_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const ITEMS_CACHE_TTL_MS = 10 * 60 * 1000;
const ROTATION_INTERVAL_MS = 5 * 60 * 1000;
const ROTATION_BATCH_SIZE = 5;
const GLOBAL_REFRESH_LIMIT = 5;
const MAX_TARGET_ITEMS = 15;
const ITEM_UPSERT_BATCH_SIZE = 50;
const LISTING_UPSERT_BATCH_SIZE = 10;
const RECENT_RUNNING_SYNC_MS = 4 * 60 * 1000;

const SYNC_LOCK_KEY = 9418123;
const SYNC_LEASE_SECONDS = 10 * 60;

interface ItemRef {
  name: string;
  tier: number | null;
  rarity?: string | null;
  type?: string | null;
  item_type?: string | null;
}

interface ItemRecord {
  id: number;
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
}

interface ItemUpsert {
  name: string;
  tier: number | null;
  rarity: string | null;
  type: string | null;
  item_type: string | null;
  icon_format: string | null;
  icon_value: string | null;
  first_seen: string;
}

interface ListingSyncResult {
  inserted_count: number;
  updated_count: number;
  skipped_count: number;
}

interface GlobalListingsFetchResult {
  listings: Listing[];
  pagesFetched: number;
  reportedTotal: number | null;
  seenCount: number;
  duplicateCount: number;
  oldestTimestamp: string | null;
  newestTimestamp: string | null;
  cutoffTimestamp: string | null;
  pageCapHit: boolean;
}

interface SyncRunUpdate {
  status: "success" | "partial" | "failed" | "skipped";
  finished_at: string;
  duration_ms: number;
  global_pages_fetched?: number;
  global_page_size?: number;
  global_reported_total?: number | null;
  global_listings_seen?: number;
  global_unique_listings?: number;
  global_duplicate_listings?: number;
  global_oldest_timestamp?: string | null;
  global_newest_timestamp?: string | null;
  global_cutoff_timestamp?: string | null;
  global_page_cap_hit?: boolean;
  item_targets?: number;
  item_specific_listings?: number;
  unique_listings_total?: number;
  listings_inserted?: number;
  listings_updated?: number;
  listings_skipped?: number;
  warnings?: string[];
  error_message?: string | null;
  metadata?: Record<string, unknown>;
}

interface SyncDeferResult {
  should_defer: boolean;
  reason: string | null;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

let cachedItems: ItemRecord[] | null = null;
let cachedItemsAt = 0;

function makeItemKey(name: string, tier: number | null) {
  return `${name}::${tier ?? ""}`;
}

function sortItemRefs(a: ItemRef, b: ItemRef) {
  const nameSort = a.name.localeCompare(b.name);
  if (nameSort !== 0) return nameSort;
  const aTier = a.tier ?? -1;
  const bTier = b.tier ?? -1;
  return aTier - bTier;
}

function pickRotatingWindow<T>(items: T[], rotationIndex: number, limit: number) {
  if (items.length <= limit) return items;
  const start = (rotationIndex * limit) % items.length;
  const end = start + limit;
  if (end <= items.length) return items.slice(start, end);
  return items.slice(start).concat(items.slice(0, end - items.length));
}

function chunkArray<T>(items: T[], size: number) {
  return Array.from(
    { length: Math.ceil(items.length / size) },
    (_, batchIndex) => ({
      batchIndex,
      batch: items.slice(batchIndex * size, (batchIndex + 1) * size),
    })
  );
}

function getListingTimestamp(listing: Listing) {
  const timestamp = Date.parse(listing.timestamp);
  return Number.isFinite(timestamp) ? timestamp : null;
}

async function fetchGlobalListings(cutoffTimestamp: number | null): Promise<GlobalListingsFetchResult> {
  const unique = new Map<string, Listing>();
  let pagesFetched = 0;
  let reportedTotal: number | null = null;
  let seenCount = 0;
  let duplicateCount = 0;
  let oldestTimestamp: number | null = null;
  let newestTimestamp: number | null = null;
  let pageCapHit = false;

  for (let page = 1; page <= MAX_GLOBAL_PAGES; page += 1) {
    if (reportedTotal != null && (page - 1) * GLOBAL_PAGE_SIZE >= reportedTotal) break;

    const data = await fetchListingsPage(WYNNVENTORY_API_KEY, { page, page_size: GLOBAL_PAGE_SIZE });
    const items = data.items || [];
    pagesFetched += 1;
    seenCount += items.length;

    if (data.total != null) {
      reportedTotal = data.total;
    }

    if (!items.length) break;

    let pageOldestTimestamp: number | null = null;

    for (const item of items) {
      const timestamp = getListingTimestamp(item);
      if (timestamp != null) {
        oldestTimestamp = oldestTimestamp == null ? timestamp : Math.min(oldestTimestamp, timestamp);
        newestTimestamp = newestTimestamp == null ? timestamp : Math.max(newestTimestamp, timestamp);
        pageOldestTimestamp = pageOldestTimestamp == null ? timestamp : Math.min(pageOldestTimestamp, timestamp);
      }

      const key = listingKey(item);
      if (!unique.has(key)) {
        unique.set(key, item);
      } else {
        duplicateCount += 1;
      }
    }

    if (cutoffTimestamp == null || (pageOldestTimestamp != null && pageOldestTimestamp < cutoffTimestamp)) {
      break;
    }

    if (page === MAX_GLOBAL_PAGES) {
      pageCapHit = true;
    }
  }

  return {
    listings: Array.from(unique.values()),
    pagesFetched,
    reportedTotal,
    seenCount,
    duplicateCount,
    oldestTimestamp: oldestTimestamp == null ? null : new Date(oldestTimestamp).toISOString(),
    newestTimestamp: newestTimestamp == null ? null : new Date(newestTimestamp).toISOString(),
    cutoffTimestamp: cutoffTimestamp == null ? null : new Date(cutoffTimestamp).toISOString(),
    pageCapHit,
  };
}

async function getItemsList(supabase: SupabaseClient) {
  if (cachedItems && Date.now() - cachedItemsAt < ITEMS_CACHE_TTL_MS) {
    return cachedItems;
  }

  const { data, error } = await supabase
    .from("items")
    .select("id, name, tier, rarity, type")
    .order("name");

  if (error) {
    console.error("[SYNC] Failed to load items list:", error);
    return cachedItems || [];
  }

  cachedItems = (data || []) as ItemRecord[];
  cachedItemsAt = Date.now();
  return cachedItems;
}

async function getLastCompletedFullSyncStartedAt(supabase: SupabaseClient) {
  const { data, error } = await supabase
    .from("sync_price_runs")
    .select("started_at")
    .eq("mode", "full")
    .in("status", ["success", "partial"])
    .not("finished_at", "is", null)
    .gt("global_pages_fetched", 0)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[SYNC] Failed to load last sync run:", error);
    return null;
  }

  const startedAt = typeof data?.started_at === "string" ? Date.parse(data.started_at) : NaN;
  return Number.isFinite(startedAt) ? startedAt : null;
}

async function hasRecentRunningSync(supabase: SupabaseClient) {
  const cutoff = new Date(Date.now() - RECENT_RUNNING_SYNC_MS).toISOString();
  const { data, error } = await supabase
    .from("sync_price_runs")
    .select("id, started_at")
    .eq("mode", "full")
    .eq("status", "running")
    .gte("started_at", cutoff)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("[SYNC] Failed to check recent running sync:", error);
    return null;
  }

  return data ?? null;
}

async function createSyncRun(supabase: SupabaseClient, mode: string) {
  const { data, error } = await supabase
    .from("sync_price_runs")
    .insert({ mode, status: "running" })
    .select("id")
    .single();

  if (error) {
    console.error("[SYNC] Failed to create sync run:", error);
    return null;
  }

  return typeof data?.id === "number" ? data.id : null;
}

async function finishSyncRun(
  supabase: SupabaseClient,
  runId: number | null,
  update: SyncRunUpdate
) {
  if (runId == null) return;

  const { error } = await supabase
    .from("sync_price_runs")
    .update(update)
    .eq("id", runId);

  if (error) {
    console.error("[SYNC] Failed to update sync run:", error);
  }
}

async function shouldDeferSync(supabase: SupabaseClient) {
  const { data, error } = await supabase.rpc("sync_prices_should_defer");

  if (error) {
    console.error("[SYNC] Failed to check defer state:", error);
    return { shouldDefer: false, reason: null };
  }

  const result = (Array.isArray(data) ? data[0] : data) as SyncDeferResult | null;
  return {
    shouldDefer: result?.should_defer === true,
    reason: typeof result?.reason === "string" ? result.reason : null,
  };
}

async function tryAcquireLock(
  supabase: SupabaseClient,
  ownerToken: string
) {
  const { data, error } = await supabase.rpc("try_maintenance_lease", {
    requested_lock_key: SYNC_LOCK_KEY,
    requested_owner_token: ownerToken,
    requested_lease_seconds: SYNC_LEASE_SECONDS,
  });

  if (error) {
    console.error("[SYNC] Failed to acquire lock:", error);
    return false;
  }

  return data === true;
}

async function releaseLock(
  supabase: SupabaseClient,
  ownerToken: string
) {
  const { error } = await supabase.rpc("release_maintenance_lease", {
    requested_lock_key: SYNC_LOCK_KEY,
    requested_owner_token: ownerToken,
  });

  if (error) {
    console.error("[SYNC] Failed to release lock:", error);
  }
}

function parseRequestedItems(payload: Record<string, unknown>) {
  const items: ItemRef[] = [];

  const maybeItems = payload.items;
  if (Array.isArray(maybeItems)) {
    for (const entry of maybeItems) {
      if (!entry || typeof entry !== "object") continue;
      const name = (entry as { name?: unknown }).name;
      const tier = (entry as { tier?: unknown }).tier;
      if (typeof name === "string" && name.trim()) {
        items.push({ name: name.trim(), tier: typeof tier === "number" ? tier : null });
      }
    }
  }

  if (items.length === 0) {
    const name = payload.item;
    const tier = payload.tier;
    if (typeof name === "string" && name.trim()) {
      items.push({ name: name.trim(), tier: typeof tier === "number" ? tier : null });
    }
  }

  return items;
}

Deno.serve(async (req: Request) => {
  const errors: string[] = [];
  const warnings: string[] = [];
  const startTime = Date.now();

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  let lockAcquired = false;
  const lockOwnerToken = crypto.randomUUID();
  let syncRunId: number | null = null;

  try {
    if (!WYNNVENTORY_API_KEY) {
      return jsonResponse(
        {
          ok: false,
          message: "Sync prices is not configured.",
          error: "WYNNVENTORY_API_KEY not configured",
        },
        500
      );
    }

    lockAcquired = await tryAcquireLock(supabase, lockOwnerToken);
    if (!lockAcquired) {
      return jsonResponse(
        {
          ok: true,
          message: "Sync already running.",
          status: "running",
        },
        202
      );
    }

    let payload: Record<string, unknown> = {};
    if (req.method !== "GET") {
      try {
        payload = (await req.json()) as Record<string, unknown>;
      } catch {
        payload = {};
      }
    }

    const mode = payload.mode === "item" ? "item" : "full";
    const requestedItems = parseRequestedItems(payload);
    const onDemandOnly = mode === "item" && requestedItems.length > 0;

    if (!onDemandOnly) {
      const runningSync = await hasRecentRunningSync(supabase);
      if (runningSync) {
        return jsonResponse(
          {
            ok: true,
            message: "Sync already running.",
            status: "running",
            runId: runningSync.id,
            startedAt: runningSync.started_at,
          },
          202
        );
      }
    }

    syncRunId = await createSyncRun(supabase, mode);

    if (!onDemandOnly) {
      const deferState = await shouldDeferSync(supabase);
      if (deferState.shouldDefer) {
        const totalTime = Date.now() - startTime;
        await finishSyncRun(supabase, syncRunId, {
          status: "skipped",
          finished_at: new Date().toISOString(),
          duration_ms: totalTime,
          warnings: deferState.reason ? [deferState.reason] : [],
          metadata: { reason: deferState.reason },
        });

        return jsonResponse({
          ok: true,
          message: "Sync deferred while listings maintenance is active.",
          durationMs: totalTime,
          status: "deferred",
          reason: deferState.reason,
        });
      }
    }

    console.log(`[SYNC] Starting sync (${mode})...`);

    const now = new Date().toISOString();

    const lastCompletedSyncStartedAt = onDemandOnly
      ? null
      : await getLastCompletedFullSyncStartedAt(supabase);
    const globalCutoffTimestamp = onDemandOnly
      ? null
      : (lastCompletedSyncStartedAt ?? Date.now()) - GLOBAL_OVERLAP_MS;

    const globalFetch = onDemandOnly
      ? {
          listings: [],
          pagesFetched: 0,
          reportedTotal: null,
          seenCount: 0,
          duplicateCount: 0,
          oldestTimestamp: null,
          newestTimestamp: null,
          cutoffTimestamp: null,
          pageCapHit: false,
        } satisfies GlobalListingsFetchResult
      : await fetchGlobalListings(globalCutoffTimestamp);
    const globalListings = globalFetch.listings;
    console.log(
      `[SYNC] Global listings: ${globalListings.length} unique from ${globalFetch.pagesFetched} page(s)`
    );
    if (globalFetch.pageCapHit) {
      warnings.push(
        `Global listing page cap hit before overlap cutoff (${MAX_GLOBAL_PAGES} pages fetched).`
      );
    }

    const globalItemStats = new Map<string, { item: ItemRef; latestTimestamp: number }>();
    for (const listing of globalListings) {
      const key = makeItemKey(listing.name, listing.tier ?? null);
      const timestamp = Date.parse(listing.timestamp) || 0;
      const existing = globalItemStats.get(key);
      if (!existing || timestamp > existing.latestTimestamp) {
        globalItemStats.set(key, {
          item: {
            name: listing.name,
            tier: listing.tier ?? null,
            rarity: listing.rarity,
            type: listing.type,
            item_type: listing.item_type,
          },
          latestTimestamp: timestamp,
        });
      }
    }

    const globalItemCandidates = Array.from(globalItemStats.values())
      .sort((a, b) => b.latestTimestamp - a.latestTimestamp)
      .slice(0, onDemandOnly ? 0 : GLOBAL_REFRESH_LIMIT)
      .map((entry) => entry.item);

    const itemsFromDb = onDemandOnly ? [] : await getItemsList(supabase);
    const rotationIndex = Math.floor(Date.now() / ROTATION_INTERVAL_MS);
    const rotationCandidates = onDemandOnly
      ? []
      : pickRotatingWindow(
          itemsFromDb
            .map((item) => ({
              name: item.name,
              tier: item.tier ?? null,
              rarity: item.rarity,
              type: item.type ?? null,
            }))
            .sort(sortItemRefs),
          rotationIndex,
          ROTATION_BATCH_SIZE
        );

    const targetMap = new Map<string, ItemRef>();
    for (const item of requestedItems) {
      targetMap.set(makeItemKey(item.name, item.tier ?? null), item);
    }
    for (const item of globalItemCandidates) {
      if (targetMap.size >= MAX_TARGET_ITEMS) break;
      targetMap.set(makeItemKey(item.name, item.tier ?? null), item);
    }
    for (const item of rotationCandidates) {
      if (targetMap.size >= MAX_TARGET_ITEMS) break;
      targetMap.set(makeItemKey(item.name, item.tier ?? null), item);
    }

    const targetItems = Array.from(targetMap.values()).sort(sortItemRefs);
    const itemListingCutoff = onDemandOnly ? null : Date.now() - ITEM_LISTING_MAX_AGE_MS;

    const itemListingResults = await Promise.all(targetItems.map(async (item) => {
      try {
        const listings = await fetchItemListings(WYNNVENTORY_API_KEY, item, {
          minTimestamp: itemListingCutoff,
          maxPages: MAX_ITEM_PAGES,
          pageSize: ITEM_PAGE_SIZE,
        });
        console.log(`[SYNC] Item refresh ${item.name} (${item.tier ?? "-"}): ${listings.length}`);
        return listings;
      } catch (error) {
        errors.push(`Item refresh failed for ${item.name}: ${(error as Error).message}`);
        return [];
      }
    }));
    const itemSpecificListings = itemListingResults.flat();

    const allListingsMap = new Map<string, Listing>();
    for (const listing of globalListings) {
      allListingsMap.set(listingKey(listing), listing);
    }
    for (const listing of itemSpecificListings) {
      allListingsMap.set(listingKey(listing), listing);
    }
    const allListings = Array.from(allListingsMap.values());

    if (allListings.length === 0) {
      const totalTime = Date.now() - startTime;
      await finishSyncRun(supabase, syncRunId, {
        status: errors.length === 0 ? "success" : "partial",
        finished_at: new Date().toISOString(),
        duration_ms: totalTime,
        global_pages_fetched: globalFetch.pagesFetched,
        global_page_size: GLOBAL_PAGE_SIZE,
        global_reported_total: globalFetch.reportedTotal,
        global_listings_seen: globalFetch.seenCount,
        global_unique_listings: globalFetch.listings.length,
        global_duplicate_listings: globalFetch.duplicateCount,
        global_oldest_timestamp: globalFetch.oldestTimestamp,
        global_newest_timestamp: globalFetch.newestTimestamp,
        global_cutoff_timestamp: globalFetch.cutoffTimestamp,
        global_page_cap_hit: globalFetch.pageCapHit,
        item_targets: targetItems.length,
        item_specific_listings: itemSpecificListings.length,
        unique_listings_total: 0,
        warnings: [...warnings, ...errors],
        metadata: {
          requestedItems: requestedItems.length,
          globalRefreshLimit: GLOBAL_REFRESH_LIMIT,
          rotationBatchSize: ROTATION_BATCH_SIZE,
        },
      });
      return jsonResponse({
        ok: true,
        message: "No listings to sync.",
        durationMs: totalTime,
        listingsUpserted: 0,
        itemsRefreshed: targetItems.length,
        global: {
          pagesFetched: globalFetch.pagesFetched,
          pageCapHit: globalFetch.pageCapHit,
          oldestTimestamp: globalFetch.oldestTimestamp,
          newestTimestamp: globalFetch.newestTimestamp,
          cutoffTimestamp: globalFetch.cutoffTimestamp,
        },
        warnings: [...warnings, ...errors],
      });
    }

    const itemUpsertsByKey = new Map<string, ItemUpsert>();
    for (const listing of allListings) {
      const key = makeItemKey(listing.name, listing.tier ?? null);
      const firstSeen = listing.timestamp || now;
      const iconFormat = listing.icon?.format ?? null;
      const iconValue = listing.icon?.value ?? null;
      const existing = itemUpsertsByKey.get(key);

      if (!existing) {
        itemUpsertsByKey.set(key, {
          name: listing.name,
          tier: listing.tier ?? null,
          rarity: listing.rarity ?? null,
          type: listing.type ?? null,
          item_type: listing.item_type ?? null,
          icon_format: iconFormat,
          icon_value: iconValue,
          first_seen: firstSeen,
        });
        continue;
      }

      if (firstSeen && existing.first_seen) {
        if (Date.parse(firstSeen) < Date.parse(existing.first_seen)) {
          existing.first_seen = firstSeen;
        }
      }

      if (!existing.rarity && listing.rarity) {
        existing.rarity = listing.rarity;
      }
      if (!existing.type && listing.type) {
        existing.type = listing.type;
      }
      if (!existing.item_type && listing.item_type) {
        existing.item_type = listing.item_type;
      }
      if (!existing.icon_format && iconFormat) {
        existing.icon_format = iconFormat;
      }
      if (!existing.icon_value && iconValue) {
        existing.icon_value = iconValue;
      }
    }

    if (itemUpsertsByKey.size > 0) {
      const itemUpsertBatches = chunkArray(Array.from(itemUpsertsByKey.values()), ITEM_UPSERT_BATCH_SIZE);
      for (const { batchIndex, batch } of itemUpsertBatches) {
        const { error: itemUpsertError } = await supabase.rpc(
          "upsert_items_from_listings",
          { entries: batch }
        );

        if (itemUpsertError) {
          errors.push(`Item upsert batch ${batchIndex} error: ${itemUpsertError.message}`);
          console.error(`[SYNC] Failed to upsert item batch ${batchIndex}:`, itemUpsertError);
        }
      }
    }

    const listingUpserts = allListings.map((listing) => ({
      name: listing.name,
      last_seen: now,
      amount: listing.amount,
      listing_price: listing.listing_price,
      timestamp: listing.timestamp,
      tier: listing.tier,
      overall_roll: listing.overall_roll,
      reroll_count: listing.reroll_count,
      shiny_stat: listing.shiny_stat,
      unidentified: listing.unidentified,
      stat_rolls: listing.stat_rolls,
    }));

    const listingBatches = chunkArray(listingUpserts, LISTING_UPSERT_BATCH_SIZE);

    const upsertResults: ListingSyncResult[] = [];
    for (const { batchIndex, batch } of listingBatches) {
      const { data: syncRows, error: upsertError } = await supabase
        .rpc("upsert_listings_from_v2_sync", { entries: batch });

      if (upsertError) {
        errors.push(`Batch ${batchIndex} error: ${upsertError.message} (code: ${upsertError.code})`);
        console.error(`[SYNC] Batch ${batchIndex} failed:`, upsertError);
        upsertResults.push({ inserted_count: 0, updated_count: 0, skipped_count: 0 });
        continue;
      }

      const result = (syncRows?.[0] ?? {
        inserted_count: 0,
        updated_count: 0,
        skipped_count: batch.length,
      }) as ListingSyncResult;

      upsertResults.push(result);
    }
    const listingsInserted = upsertResults.reduce((sum, result) => sum + result.inserted_count, 0);
    const listingsUpdated = upsertResults.reduce((sum, result) => sum + result.updated_count, 0);
    const listingsSkipped = upsertResults.reduce((sum, result) => sum + result.skipped_count, 0);
    const listingsUpserted = listingsInserted + listingsUpdated;

    const totalTime = Date.now() - startTime;
    const listingsUpsertedLabel = `${listingsUpserted.toLocaleString("en-US")} listing${
      listingsUpserted === 1 ? "" : "s"
    }`;
    const durationSeconds = (totalTime / 1000).toFixed(1);
    await finishSyncRun(supabase, syncRunId, {
      status: errors.length === 0 ? "success" : "partial",
      finished_at: new Date().toISOString(),
      duration_ms: totalTime,
      global_pages_fetched: globalFetch.pagesFetched,
      global_page_size: GLOBAL_PAGE_SIZE,
      global_reported_total: globalFetch.reportedTotal,
      global_listings_seen: globalFetch.seenCount,
      global_unique_listings: globalFetch.listings.length,
      global_duplicate_listings: globalFetch.duplicateCount,
      global_oldest_timestamp: globalFetch.oldestTimestamp,
      global_newest_timestamp: globalFetch.newestTimestamp,
      global_cutoff_timestamp: globalFetch.cutoffTimestamp,
      global_page_cap_hit: globalFetch.pageCapHit,
      item_targets: targetItems.length,
      item_specific_listings: itemSpecificListings.length,
      unique_listings_total: allListings.length,
      listings_inserted: listingsInserted,
      listings_updated: listingsUpdated,
      listings_skipped: listingsSkipped,
      warnings: [...warnings, ...errors],
      metadata: {
        requestedItems: requestedItems.length,
        globalRefreshLimit: GLOBAL_REFRESH_LIMIT,
        rotationBatchSize: ROTATION_BATCH_SIZE,
      },
    });

    return jsonResponse({
      ok: errors.length === 0,
      message: `Synced ${listingsUpsertedLabel} in ${durationSeconds}s.`,
      durationMs: totalTime,
      listingsUpserted,
      listingsInserted,
      listingsUpdated,
      listingsSkipped,
      itemsRefreshed: targetItems.length,
      listings: {
        globalCount: globalListings.length,
        globalSeenCount: globalFetch.seenCount,
        globalDuplicateCount: globalFetch.duplicateCount,
        globalPagesFetched: globalFetch.pagesFetched,
        globalReportedTotal: globalFetch.reportedTotal,
        globalOldestTimestamp: globalFetch.oldestTimestamp,
        globalNewestTimestamp: globalFetch.newestTimestamp,
        globalCutoffTimestamp: globalFetch.cutoffTimestamp,
        globalPageCapHit: globalFetch.pageCapHit,
        itemSpecificCount: itemSpecificListings.length,
        itemPageSize: ITEM_PAGE_SIZE,
        maxItemPages: MAX_ITEM_PAGES,
        itemListingMaxAgeMs: itemListingCutoff == null ? null : ITEM_LISTING_MAX_AGE_MS,
      },
      items: {
        requested: requestedItems.length,
        globalCandidates: globalItemCandidates.length,
        rotationCandidates: rotationCandidates.length,
      },
      warnings: [...warnings, ...errors],
    });
  } catch (error) {
    console.error("[SYNC] Error:", error);
    await finishSyncRun(supabase, syncRunId, {
      status: "failed",
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - startTime,
      warnings: [...warnings, ...errors],
      error_message: (error as Error).message,
    });
    return jsonResponse(
      {
        ok: false,
        message: "Sync prices failed.",
        error: (error as Error).message,
        debugErrors: errors,
      },
      500
    );
  } finally {
    if (lockAcquired) {
      await releaseLock(supabase, lockOwnerToken);
    }
  }
});
