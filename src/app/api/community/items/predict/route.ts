import { NextResponse } from "next/server";
import {
  checkApiRateLimit,
  getClientIp,
  rateLimitHeaders,
} from "@/lib/api-rate-limit";
import {
  parseStatRollsInput,
  predictCommunityItemPrice,
} from "@/lib/community-market";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";

export const runtime = "nodejs";

const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_SECONDS = 60;

type PredictBody = {
  item?: unknown;
  stats?: unknown;
  statRolls?: unknown;
  rerollCount?: unknown;
  isShiny?: unknown;
};

async function enforceRateLimit(request: Request) {
  const supabase = createSupabaseAdminClient();
  const result = await checkApiRateLimit(
    supabase,
    `community:items:predict:${getClientIp(request)}`,
    RATE_LIMIT_MAX,
    RATE_LIMIT_WINDOW_SECONDS
  );
  return { result, headers: rateLimitHeaders(result, RATE_LIMIT_MAX) };
}

function coerceStatRolls(value: unknown) {
  if (typeof value === "string") {
    return parseStatRollsInput(value);
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {
      ok: false as const,
      error: "Provide statRolls as an object or stats as `apiName=roll` pairs.",
    };
  }

  const rolls: Record<string, number> = {};
  for (const [key, rawRoll] of Object.entries(value)) {
    const roll = typeof rawRoll === "number" ? rawRoll : Number(rawRoll);
    if (!Number.isFinite(roll) || roll < 0 || roll > 100) {
      return {
        ok: false as const,
        error: `Roll for \`${key}\` must be between 0 and 100.`,
      };
    }
    rolls[key] = roll;
  }

  return { ok: true as const, rolls };
}

export async function POST(request: Request) {
  let rateLimit;
  try {
    rateLimit = await enforceRateLimit(request);
  } catch (error) {
    console.error("Failed to check community prediction API rate limit", error);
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

  let body: PredictBody;
  try {
    body = (await request.json()) as PredictBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body." },
      { status: 400, headers: rateLimit.headers }
    );
  }

  if (typeof body.item !== "string" || !body.item.trim()) {
    return NextResponse.json(
      { error: "Body field `item` is required." },
      { status: 400, headers: rateLimit.headers }
    );
  }

  const parsedRolls = coerceStatRolls(body.statRolls ?? body.stats);
  if (!parsedRolls.ok) {
    return NextResponse.json(
      { error: parsedRolls.error },
      { status: 400, headers: rateLimit.headers }
    );
  }

  const rerollCount =
    typeof body.rerollCount === "number" && Number.isFinite(body.rerollCount)
      ? Math.max(0, Math.trunc(body.rerollCount))
      : 0;

  try {
    const result = await predictCommunityItemPrice({
      item: body.item,
      statRolls: parsedRolls.rolls,
      rerollCount,
      isShiny: body.isShiny === true,
    });

    if (!result.ok) {
      return NextResponse.json(result, {
        status: result.status,
        headers: rateLimit.headers,
      });
    }

    return NextResponse.json(result.result, { headers: rateLimit.headers });
  } catch (error) {
    console.error("Failed to predict community item price", error);
    return NextResponse.json(
      { error: "Failed to predict item price." },
      { status: 500, headers: rateLimit.headers }
    );
  }
}
