import { NextResponse } from "next/server";
import {
  checkApiRateLimit,
  getClientIp,
  rateLimitHeaders,
} from "@/lib/api-rate-limit";
import { getCommunityItemPrice } from "@/lib/community-market";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

export const runtime = "nodejs";

const RATE_LIMIT_MAX = 60;
const RATE_LIMIT_WINDOW_SECONDS = 60;

async function enforceRateLimit(request: Request) {
  const supabase = createSupabaseAdminClient();
  const result = await checkApiRateLimit(
    supabase,
    `community:items:price:${getClientIp(request)}`,
    RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_SECONDS
  );
  return { result, headers: rateLimitHeaders(result, RATE_LIMIT_MAX) };
}

export async function GET(request: Request) {
  let rateLimit;
  try {
    rateLimit = await enforceRateLimit(request);
  } catch (error) {
    console.error("Failed to check community item price API rate limit", error);
    return NextResponse.json(
      { error: "Rate limit check failed." },
      { status: 503 }
    );
  }

  if (!rateLimit.result.allowed) {
    return NextResponse.json(
      {
        error: "Rate limit exceeded.",
        retryAfterSeconds: rateLimit.result.retryAfterSeconds,
      },
      {
        status: 429,
        headers: {
          ...rateLimit.headers,
          "Retry-After": String(rateLimit.result.retryAfterSeconds),
        },
      }
    );
  }

  const item = new URL(request.url).searchParams.get("item")?.trim();
  if (!item) {
    return NextResponse.json(
      { error: "Missing item query parameter." },
      { status: 400, headers: rateLimit.headers }
    );
  }

  try {
    const result = await getCommunityItemPrice(item);
    if (!result.ok) {
      return NextResponse.json(result, {
        status: result.status,
        headers: rateLimit.headers,
      });
    }

    return NextResponse.json(result.result, { headers: rateLimit.headers });
  } catch (error) {
    console.error("Failed to fetch community item price", error);
    return NextResponse.json(
      { error: "Failed to fetch item price." },
      { status: 500, headers: rateLimit.headers }
    );
  }
}
