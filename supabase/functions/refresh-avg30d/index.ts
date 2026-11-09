// react-doctor-disable-file deslop/unused-file -- Supabase Edge Function deployment entrypoint, invoked by Supabase rather than the Next.js import graph.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fetchAveragePrice } from "../_shared/wynnventory.ts";

const WYNNVENTORY_API_KEY = Deno.env.get("WYNNVENTORY_API_KEY") || "";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CONCURRENCY = 8;
const UPDATE_BATCH_SIZE = 500;
const DEFAULT_PAGE_SIZE = 1000;
const AVG30D_LOCK_KEY = 9418137;
const AVG30D_LEASE_SECONDS = 60 * 60;

interface ItemRow {
  id: number;
  name: string;
  tier: number | null;
}

type RequestPayload = {
  page?: number;
  page_size?: number;
};

async function fetchPrice(item: ItemRow): Promise<number | null> {
  return fetchAveragePrice(WYNNVENTORY_API_KEY, item);
}

async function runWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    const current = nextIndex;
    nextIndex += 1;
    if (current >= items.length) {
      return;
    }
    results[current] = await worker(items[current]);
    await runWorker();
  };

  const runners = Array.from({ length: Math.min(limit, items.length) }, runWorker);
  await Promise.all(runners);
  return results;
}

async function tryAcquireLock(
  supabase: SupabaseClient,
  ownerToken: string
) {
  const { data, error } = await supabase.rpc("try_maintenance_lease", {
    requested_lock_key: AVG30D_LOCK_KEY,
    requested_owner_token: ownerToken,
    requested_lease_seconds: AVG30D_LEASE_SECONDS,
  });
  if (error) {
    console.error("[AVG30D] Failed to acquire lock:", error);
    return false;
  }
  return data === true;
}

async function releaseLock(
  supabase: SupabaseClient,
  ownerToken: string
) {
  const { error } = await supabase.rpc("release_maintenance_lease", {
    requested_lock_key: AVG30D_LOCK_KEY,
    requested_owner_token: ownerToken,
  });
  if (error) {
    console.error("[AVG30D] Failed to release lock:", error);
  }
}

async function loadItemsPage(
  supabase: SupabaseClient,
  page: number,
  pageSize: number
) {
  const offset = page * pageSize;
  const { data, error } = await supabase
    .from("items")
    .select("id, name, tier")
    .order("id")
    .range(offset, offset + pageSize - 1);

  if (error) {
    throw new Error(error.message);
  }

  return (data || []) as ItemRow[];
}

Deno.serve(async (req: Request) => {
  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  let lockAcquired = false;
  const lockOwnerToken = crypto.randomUUID();

  try {
    if (!WYNNVENTORY_API_KEY) {
      return new Response(JSON.stringify({ error: "WYNNVENTORY_API_KEY not configured" }), {
        status: 500,
        headers: { "Content-Type": "application/json" },
      });
    }

    lockAcquired = await tryAcquireLock(supabase, lockOwnerToken);
    if (!lockAcquired) {
      return new Response(JSON.stringify({ message: "Avg30d refresh already running" }), {
        status: 202,
        headers: { "Content-Type": "application/json" },
      });
    }

    let payload: RequestPayload = {};
    if (req.method !== "GET") {
      try {
        payload = (await req.json()) as RequestPayload;
      } catch {
        payload = {};
      }
    }

    const page = Number.isFinite(payload.page) ? Math.max(0, Math.trunc(payload.page!)) : 0;
    const pageSize = Number.isFinite(payload.page_size)
      ? Math.min(2000, Math.max(1, Math.trunc(payload.page_size!)))
      : DEFAULT_PAGE_SIZE;

    const rows = await loadItemsPage(supabase, page, pageSize);
    const updates: Array<{ id: number; avg_30d: number }> = [];
    const errors: string[] = [];

    await runWithConcurrency(rows, CONCURRENCY, async (item) => {
      try {
        const avg30d = await fetchPrice(item);
        if (avg30d !== null) {
          updates.push({ id: item.id, avg_30d: avg30d });
        }
      } catch (err) {
        errors.push(`${item.name} (${item.tier ?? "-"}): ${(err as Error).message}`);
      }
    });

    const updateBatches = Array.from(
      { length: Math.ceil(updates.length / UPDATE_BATCH_SIZE) },
      (_, batchIndex) => ({
        batchIndex,
        batch: updates.slice(batchIndex * UPDATE_BATCH_SIZE, (batchIndex + 1) * UPDATE_BATCH_SIZE),
      })
    );

    await Promise.all(updateBatches.map(async ({ batchIndex, batch }) => {
      const { error: updateError } = await supabase.rpc("bulk_update_avg_30d", {
        updates: batch,
      });
      if (updateError) {
        errors.push(`Update batch ${batchIndex} error: ${updateError.message}`);
      }
    }));

    return new Response(
      JSON.stringify({
        success: errors.length === 0,
        page,
        page_size: pageSize,
        fetched_items: rows.length,
        updated_items: updates.length,
        errors: errors.length > 0 ? errors : undefined,
      }),
      { headers: { "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("[AVG30D] Error:", error);
    return new Response(JSON.stringify({ error: (error as Error).message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  } finally {
    if (lockAcquired) {
      await releaseLock(supabase, lockOwnerToken);
    }
  }
});
