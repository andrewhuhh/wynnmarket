import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkApiRateLimit, rateLimitHeaders } from "@/lib/api-rate-limit";
import { supabase } from "@/lib/supabase";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import {
  isTradeGearItem,
  mapTradeListingRow,
  resolveTradeItem,
  sanitizeNote,
  TRADE_LISTING_EXPIRY_DAYS,
  TRADE_LISTING_SELECT,
  TRADE_MAX_ACTIVE_LISTINGS,
  TRADE_MAX_AMOUNT,
  TRADE_MAX_PRICE,
  TRADE_PAGE_SIZE_DEFAULT,
  TRADE_PAGE_SIZES,
  TRADE_PRICE_MODES,
  TRADE_SHINY_STAT_MAX,
  TRADE_SIDES,
  TRADE_SORTS,
  validateAndBuildStatRolls,
  validateDiscordHandle,
  type TradeListingRow,
  type TradePriceMode,
  type TradeSide,
  type TradeSort,
} from "@/lib/trade-board";
import { hydrateOfficialItemData } from "@/lib/official-item-data";
import { hydrateTradeListingRows } from "@/lib/trade-board-server";
import { attachTradeSuggestedPrices } from "@/lib/trade-suggested-price-server";
import { getSupabaseUrl } from "@/lib/supabase-url";

export const runtime = "nodejs";

const CREATE_RATE_LIMIT_MAX = 10;
const CREATE_RATE_LIMIT_WINDOW_SECONDS = 3600;
const MINE_LISTING_LIMIT = 200;

function getBearerToken(request: NextRequest): string | null {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

function createSupabaseAuthClient() {
  const supabaseUrl = getSupabaseUrl();
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("Supabase auth client is not configured.");
  }

  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function getAuthenticatedUser(request: NextRequest) {
  const bearerToken = getBearerToken(request);
  if (!bearerToken) return null;

  const authSupabase = createSupabaseAuthClient();
  const {
    data: { user },
    error,
  } = await authSupabase.auth.getUser(bearerToken);

  if (error || !user) return null;
  return user;
}

function parseEnumParam<T extends string>(
  value: string | null,
  allowed: readonly T[]
): T | null {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

function parsePriceParam(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

type SortableQuery = {
  order(
    column: string,
    options?: { ascending?: boolean; nullsFirst?: boolean }
  ): SortableQuery;
};

function applySort<T extends SortableQuery>(query: T, sort: TradeSort): T {
  switch (sort) {
    case "price_asc":
      return query
        .order("price", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false }) as T;
    case "price_desc":
      return query
        .order("price", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }) as T;
    case "roll_desc":
      return query
        .order("overall_roll", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }) as T;
    case "expiring":
      return query.order("expires_at", { ascending: true }) as T;
    case "newest":
    default:
      return query
        .order("bumped_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false }) as T;
  }
}

async function getOwnListings(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Sign in to view your listings." }, { status: 401 });
  }

  const adminSupabase = createSupabaseAdminClient();
  const { data, error, count } = await adminSupabase
    .from("market_listings")
    .select(TRADE_LISTING_SELECT, { count: "exact" })
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(MINE_LISTING_LIMIT);

  if (error) {
    console.error("Failed to load own trade listings:", error);
    return NextResponse.json({ error: "Failed to load listings." }, { status: 500 });
  }

  const rows = await hydrateTradeListingRows((data ?? []) as unknown as TradeListingRow[]);
  const listings = await attachTradeSuggestedPrices(rows.map(mapTradeListingRow));
  return NextResponse.json(
    {
      listings,
      total: count ?? listings.length,
      page: 1,
      page_size: MINE_LISTING_LIMIT,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const params = url.searchParams;

  if (params.get("mine") === "1") {
    return getOwnListings(request);
  }

  const side = parseEnumParam<TradeSide>(params.get("side"), TRADE_SIDES);
  const sort = parseEnumParam<TradeSort>(params.get("sort"), TRADE_SORTS) ?? "newest";
  const search = params.get("search")?.trim() ?? "";
  const lister = params.get("lister")?.trim() ?? "";
  const minPrice = parsePriceParam(params.get("min_price"));
  const maxPrice = parsePriceParam(params.get("max_price"));
  const rarities = (params.get("rarity") ?? "")
    .split(",")
    .map((rarity) => rarity.trim())
    .filter(Boolean)
    .slice(0, 10);

  const parsedPage = Number.parseInt(params.get("page") ?? "1", 10);
  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;
  const parsedPageSize = Number.parseInt(
    params.get("page_size") ?? String(TRADE_PAGE_SIZE_DEFAULT),
    10
  );
  const pageSize = (TRADE_PAGE_SIZES as readonly number[]).includes(parsedPageSize)
    ? parsedPageSize
    : TRADE_PAGE_SIZE_DEFAULT;

  try {
    const selectWithJoin = rarities.length
      ? "*, item:items!inner(id,name,tier,rarity,type,icon_format,icon_value,avg_30d)"
      : TRADE_LISTING_SELECT;

    let query = supabase
      .from("market_listings")
      .select(selectWithJoin, { count: "exact" })
      .eq("status", "active")
      .gt("expires_at", new Date().toISOString());

    if (side) {
      query = query.eq("side", side);
    }

    if (search) {
      const sanitized = search.replace(/[%_]/g, "\\$&");
      query = query.ilike("item_name", `%${sanitized}%`);
    }

    if (lister) {
      query = query.eq("lister_uuid", lister);
    }

    if (minPrice !== null) {
      query = query.gte("price", minPrice);
    }

    if (maxPrice !== null) {
      query = query.lte("price", maxPrice);
    }

    if (rarities.length) {
      query = query.in("item.rarity", rarities);
    }

    const from = (page - 1) * pageSize;
    const { data, error, count } = await applySort(query, sort).range(from, from + pageSize - 1);

    if (error) {
      throw error;
    }

    const rows = await hydrateTradeListingRows((data ?? []) as unknown as TradeListingRow[]);
    const listings = await attachTradeSuggestedPrices(rows.map(mapTradeListingRow));
    return NextResponse.json(
      {
        listings,
        total: count ?? listings.length,
        page,
        page_size: pageSize,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=15",
        },
      }
    );
  } catch (error) {
    console.error("Failed to load trade listings:", error);
    return NextResponse.json({ error: "Failed to load listings." }, { status: 500 });
  }
}

type CreateListingBody = {
  side?: unknown;
  itemName?: unknown;
  amount?: unknown;
  unidentified?: unknown;
  shinyStat?: unknown;
  rerollCount?: unknown;
  statValues?: unknown;
  price?: unknown;
  priceMode?: unknown;
  contactIngame?: unknown;
  contactDiscord?: unknown;
  note?: unknown;
};

type ListerConnection = {
  wynncraft_uuid: string;
  username: string;
  rank: string | null;
  support_rank: string | null;
};

function badRequest(message: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status: 400 });
}

function coerceStatValues(value: unknown): Record<string, string> | null {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) return null;

  const statValues: Record<string, string> = {};
  for (const [key, rawValue] of Object.entries(value)) {
    if (typeof rawValue !== "string") return null;
    statValues[key] = rawValue;
  }
  return statValues;
}

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return NextResponse.json({ error: "Sign in to create a listing." }, { status: 401 });
  }

  const adminSupabase = createSupabaseAdminClient();

  const { data: connection, error: connectionError } = await adminSupabase
    .from("wynncraft_connections")
    .select("wynncraft_uuid,username,rank,support_rank")
    .eq("user_id", user.id)
    .maybeSingle<ListerConnection>();

  if (connectionError) {
    console.error("Failed to load Wynncraft connection for trade listing:", connectionError);
    return NextResponse.json({ error: "Could not load Wynncraft connection." }, { status: 500 });
  }

  if (!connection) {
    return NextResponse.json({ error: "wynncraft_connection_required" }, { status: 403 });
  }

  let rateLimit;
  try {
    rateLimit = await checkApiRateLimit(
      adminSupabase,
      `trade-create:${user.id}`,
      CREATE_RATE_LIMIT_MAX,
      CREATE_RATE_LIMIT_WINDOW_SECONDS
    );
  } catch (error) {
    console.error("Failed to check trade create rate limit:", error);
    return NextResponse.json({ error: "Rate limit check failed." }, { status: 503 });
  }

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded.", retryAfterSeconds: rateLimit.retryAfterSeconds },
      {
        status: 429,
        headers: {
          ...rateLimitHeaders(rateLimit, CREATE_RATE_LIMIT_MAX),
          "Retry-After": String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const { count: activeCount, error: countError } = await adminSupabase
    .from("market_listings")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("status", "active")
    .gt("expires_at", new Date().toISOString());

  if (countError) {
    console.error("Failed to count active trade listings:", countError);
    return NextResponse.json({ error: "Failed to create listing." }, { status: 500 });
  }

  if ((activeCount ?? 0) >= TRADE_MAX_ACTIVE_LISTINGS) {
    return NextResponse.json(
      { error: `You can have at most ${TRADE_MAX_ACTIVE_LISTINGS} active listings.` },
      { status: 409 }
    );
  }

  let body: CreateListingBody;
  try {
    body = (await request.json()) as CreateListingBody;
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const side =
    typeof body.side === "string" && (TRADE_SIDES as readonly string[]).includes(body.side)
      ? (body.side as TradeSide)
      : null;
  if (!side) {
    return badRequest("Field `side` must be `sell` or `buy`.");
  }

  if (typeof body.itemName !== "string" || !body.itemName.trim()) {
    return badRequest("Field `itemName` is required.");
  }

  let resolved;
  try {
    resolved = await resolveTradeItem(body.itemName);
  } catch (error) {
    console.error("Failed to resolve trade item:", error);
    return NextResponse.json({ error: "Failed to create listing." }, { status: 500 });
  }

  if (!resolved.item) {
    return badRequest("Item not found.", { suggestions: resolved.suggestions });
  }

  const item = resolved.item;
  // Newly listed items (e.g. ascended "Masterwork" gear) may not have official
  // data cached yet; hydrate so stat validation and gear detection work.
  try {
    item.row = await hydrateOfficialItemData(item.row);
  } catch (error) {
    console.warn("Failed to hydrate official item data:", error);
  }
  const isGear = isTradeGearItem(item.row);

  const amount =
    typeof body.amount === "number" && Number.isFinite(body.amount)
      ? Math.trunc(body.amount)
      : body.amount === undefined
        ? 1
        : null;
  if (amount === null || amount < 1 || amount > TRADE_MAX_AMOUNT) {
    return badRequest(`Field \`amount\` must be between 1 and ${TRADE_MAX_AMOUNT}.`);
  }
  if (isGear && amount !== 1) {
    return badRequest("Gear listings must have an amount of 1.");
  }

  const priceMode =
    typeof body.priceMode === "string" &&
    (TRADE_PRICE_MODES as readonly string[]).includes(body.priceMode)
      ? (body.priceMode as TradePriceMode)
      : body.priceMode === undefined
        ? "fixed"
        : null;
  if (!priceMode) {
    return badRequest("Field `priceMode` must be `fixed`, `negotiable`, or `offers`.");
  }

  let price: number | null = null;
  if (body.price !== undefined && body.price !== null) {
    if (typeof body.price !== "number" || !Number.isFinite(body.price)) {
      return badRequest("Field `price` must be a number of emeralds.");
    }
    price = Math.trunc(body.price);
  }
  if (priceMode !== "offers" && price === null) {
    return badRequest("Field `price` is required unless `priceMode` is `offers`.");
  }
  if (price !== null && (price <= 0 || price > TRADE_MAX_PRICE)) {
    return badRequest(`Field \`price\` must be between 1 and ${TRADE_MAX_PRICE} emeralds.`);
  }

  const contactIngame = body.contactIngame === undefined ? true : body.contactIngame === true;
  let contactDiscord: string | null = null;
  if (body.contactDiscord !== undefined && body.contactDiscord !== null) {
    if (typeof body.contactDiscord !== "string") {
      return badRequest("Field `contactDiscord` must be a string.");
    }
    if (body.contactDiscord.trim()) {
      contactDiscord = validateDiscordHandle(body.contactDiscord);
      if (!contactDiscord) {
        return badRequest("Field `contactDiscord` is not a valid Discord handle.");
      }
    }
  }
  if (!contactIngame && !contactDiscord) {
    return badRequest("Provide at least one contact method (in-game or Discord).");
  }

  let note: string | null = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== "string") {
      return badRequest("Field `note` must be a string.");
    }
    note = sanitizeNote(body.note) || null;
  }

  const unidentified = body.unidentified === true;

  let shinyStat: string | null = null;
  if (body.shinyStat !== undefined && body.shinyStat !== null) {
    if (typeof body.shinyStat !== "string") {
      return badRequest("Field `shinyStat` must be a string.");
    }
    shinyStat = body.shinyStat.trim().slice(0, TRADE_SHINY_STAT_MAX) || null;
  }

  let rerollCount: number | null = null;
  if (body.rerollCount !== undefined && body.rerollCount !== null) {
    if (
      typeof body.rerollCount !== "number" ||
      !Number.isInteger(body.rerollCount) ||
      body.rerollCount < 0 ||
      body.rerollCount > 50
    ) {
      return badRequest("Field `rerollCount` must be an integer between 0 and 50.");
    }
    rerollCount = body.rerollCount;
  }

  const statValues = coerceStatValues(body.statValues);
  if (statValues === null) {
    return badRequest("Field `statValues` must be an object of displayed stat values.");
  }

  const hasStatValues = Object.values(statValues).some((value) => value.trim());
  if (hasStatValues && (side !== "sell" || unidentified || !isGear)) {
    return badRequest(
      "Field `statValues` is only allowed for identified gear sell listings."
    );
  }

  const statRolls = validateAndBuildStatRolls(
    item.row.official_data ?? null,
    statValues,
    unidentified
  );
  if (!statRolls.ok) {
    return badRequest(statRolls.error, statRolls.validKeys ? { validKeys: statRolls.validKeys } : undefined);
  }

  const insertPayload = {
    user_id: user.id,
    side,
    item_id: item.row.id,
    item_name: item.row.name,
    item_tier: item.row.tier ?? null,
    amount,
    unidentified,
    shiny_stat: shinyStat,
    reroll_count: rerollCount,
    stat_rolls: statRolls.rolls.length > 0 ? statRolls.rolls : null,
    overall_roll: statRolls.overallRoll,
    price,
    price_mode: priceMode,
    contact_ingame: contactIngame,
    contact_discord: contactDiscord,
    note,
    lister_uuid: connection.wynncraft_uuid,
    lister_username: connection.username,
    lister_rank: connection.support_rank ?? connection.rank ?? null,
    expires_at: new Date(
      Date.now() + TRADE_LISTING_EXPIRY_DAYS * 24 * 60 * 60 * 1000
    ).toISOString(),
  };

  const { data: created, error: insertError } = await adminSupabase
    .from("market_listings")
    .insert(insertPayload)
    .select(TRADE_LISTING_SELECT)
    .single();

  if (insertError || !created) {
    console.error("Failed to create trade listing:", insertError);
    return NextResponse.json({ error: "Failed to create listing." }, { status: 500 });
  }

  const [listing] = await attachTradeSuggestedPrices([
    mapTradeListingRow(created as unknown as TradeListingRow),
  ]);

  return NextResponse.json(
    { listing },
    { status: 201, headers: rateLimitHeaders(rateLimit, CREATE_RATE_LIMIT_MAX) }
  );
}
