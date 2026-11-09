import { NextResponse } from "next/server";
import {
  checkApiRateLimit,
  getClientIp,
  rateLimitHeaders,
} from "@/lib/api-rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

export const runtime = "nodejs";

const HISTORY_LIMIT_DEFAULT = 5;
const HISTORY_LIMIT_MAX = 10;
const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_SECONDS = 60;

type SilverbullPriceRow = {
  emeralds_per_share: number;
  logged_at: string | null;
  notes: string | null;
  created_at: string;
};

function parseLimit(value: string | null) {
  if (!value) return HISTORY_LIMIT_DEFAULT;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return HISTORY_LIMIT_DEFAULT;
  return Math.min(Math.max(parsed, 1), HISTORY_LIMIT_MAX);
}

function serializePrice(row: SilverbullPriceRow) {
  return {
    emeraldsPerShare: row.emeralds_per_share,
    loggedAt: row.logged_at ?? row.created_at,
    notes: row.notes,
  };
}

export async function GET(request: Request) {
  const supabase = createSupabaseAdminClient();
  const url = new URL(request.url);
  const mode = url.searchParams.get("mode") ?? "current";
  const clientIp = getClientIp(request);

  let limitResult;
  try {
    limitResult = await checkApiRateLimit(
      supabase,
      `community:silverbull:${clientIp}`,
      RATE_LIMIT_MAX,
      RATE_LIMIT_WINDOW_SECONDS
    );
  } catch (error) {
    console.error("Failed to check community Silverbull API rate limit", error);
    return NextResponse.json(
      { error: "Rate limit check failed." },
      { status: 503 }
    );
  }

  const headers = rateLimitHeaders(limitResult, RATE_LIMIT_MAX);
  if (!limitResult.allowed) {
    return NextResponse.json(
      {
        error: "Rate limit exceeded.",
        retryAfterSeconds: limitResult.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          ...headers,
          "Retry-After": String(limitResult.retryAfterSeconds),
        },
      }
    );
  }

  if (mode === "current") {
    const { data, error } = await supabase
      .from("silverbull_share_prices")
      .select("emeralds_per_share, logged_at, notes, created_at")
      .order("logged_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle<SilverbullPriceRow>();

    if (error) {
      console.error("Failed to fetch community Silverbull current price", error);
      return NextResponse.json(
        { error: "Failed to fetch Silverbull Share price." },
        { status: 500, headers }
      );
    }

    return NextResponse.json(
      {
        data: data ? serializePrice(data) : null,
      },
      { headers }
    );
  }

  if (mode === "history") {
    const limit = parseLimit(url.searchParams.get("limit"));
    const { data, error } = await supabase
      .from("silverbull_share_prices")
      .select("emeralds_per_share, logged_at, notes, created_at")
      .order("logged_at", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(limit)
      .returns<SilverbullPriceRow[]>();

    if (error) {
      console.error("Failed to fetch community Silverbull price history", error);
      return NextResponse.json(
        { error: "Failed to fetch Silverbull Share price history." },
        { status: 500, headers }
      );
    }

    return NextResponse.json(
      {
        data: data.map(serializePrice),
      },
      { headers }
    );
  }

  return NextResponse.json(
    { error: "Unsupported mode. Use mode=current or mode=history." },
    { status: 400, headers }
  );
}
