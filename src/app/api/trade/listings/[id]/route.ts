import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import {
  isGearTypeString,
  mapTradeListingRow,
  sanitizeNote,
  TRADE_BUMP_COOLDOWN_HOURS,
  TRADE_LISTING_EXPIRY_DAYS,
  TRADE_LISTING_SELECT,
  TRADE_MAX_ACTIVE_LISTINGS,
  TRADE_MAX_AMOUNT,
  TRADE_MAX_PRICE,
  TRADE_PRICE_MODES,
  validateDiscordHandle,
  type TradeListingRow,
  type TradePriceMode,
} from "@/lib/trade-board";
import { attachTradeSuggestedPrices } from "@/lib/trade-suggested-price-server";
import { hydrateTradeListingRows } from "@/lib/trade-board-server";
import { getSupabaseUrl } from "@/lib/supabase-url";

export const runtime = "nodejs";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type RouteContext = { params: Promise<{ id: string }> };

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

function notFound() {
  return NextResponse.json({ error: "Listing not found." }, { status: 404 });
}

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;
  if (!UUID_PATTERN.test(id)) {
    return notFound();
  }

  try {
    const user = getBearerToken(request) ? await getAuthenticatedUser(request) : null;
    const client = user ? createSupabaseAdminClient() : supabase;

    const { data, error } = await client
      .from("market_listings")
      .select(TRADE_LISTING_SELECT)
      .eq("id", id)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (!data) {
      return notFound();
    }

    const row = data as unknown as TradeListingRow;
    if (row.status !== "active" && row.user_id !== user?.id) {
      return notFound();
    }

    const [hydratedRow] = await hydrateTradeListingRows([row]);
    const [listing] = await attachTradeSuggestedPrices([mapTradeListingRow(hydratedRow)]);
    return NextResponse.json({
      listing,
      market_context: {
        avg_30d: row.item?.avg_30d ?? null,
      },
    });
  } catch (error) {
    console.error("Failed to load trade listing:", error);
    return NextResponse.json({ error: "Failed to load listing." }, { status: 500 });
  }
}

type PatchBody = {
  action?: unknown;
  price?: unknown;
  priceMode?: unknown;
  note?: unknown;
  contactIngame?: unknown;
  contactDiscord?: unknown;
  amount?: unknown;
};

type OwnedListingResult =
  | { ok: true; row: TradeListingRow; userId: string }
  | { ok: false; response: NextResponse };

async function loadOwnedListing(
  request: NextRequest,
  id: string
): Promise<OwnedListingResult> {
  if (!UUID_PATTERN.test(id)) {
    return { ok: false, response: notFound() };
  }

  const user = await getAuthenticatedUser(request);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sign in to manage listings." }, { status: 401 }),
    };
  }

  const adminSupabase = createSupabaseAdminClient();
  const { data, error } = await adminSupabase
    .from("market_listings")
    .select(TRADE_LISTING_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("Failed to load trade listing for update:", error);
    return {
      ok: false,
      response: NextResponse.json({ error: "Failed to load listing." }, { status: 500 }),
    };
  }

  if (!data) {
    return { ok: false, response: notFound() };
  }

  const row = data as unknown as TradeListingRow;
  if (row.user_id !== user.id) {
    return {
      ok: false,
      response: NextResponse.json({ error: "You do not own this listing." }, { status: 403 }),
    };
  }

  return { ok: true, row, userId: user.id };
}

async function applyListingUpdate(
  id: string,
  update: Record<string, unknown>
): Promise<NextResponse> {
  const adminSupabase = createSupabaseAdminClient();
  const { data, error } = await adminSupabase
    .from("market_listings")
    .update(update)
    .eq("id", id)
    .select(TRADE_LISTING_SELECT)
    .single();

  if (error || !data) {
    console.error("Failed to update trade listing:", error);
    return NextResponse.json({ error: "Failed to update listing." }, { status: 500 });
  }

  const [listing] = await attachTradeSuggestedPrices([
    mapTradeListingRow(data as unknown as TradeListingRow),
  ]);
  return NextResponse.json({ listing });
}

function buildEditUpdate(row: TradeListingRow, body: PatchBody): NextResponse | Record<string, unknown> {
  const update: Record<string, unknown> = {};

  let priceMode: TradePriceMode = row.price_mode;
  if (body.priceMode !== undefined) {
    if (
      typeof body.priceMode !== "string" ||
      !(TRADE_PRICE_MODES as readonly string[]).includes(body.priceMode)
    ) {
      return badRequest("Field `priceMode` must be `fixed`, `negotiable`, or `offers`.");
    }
    priceMode = body.priceMode as TradePriceMode;
    update.price_mode = priceMode;
  }

  let price: number | null = row.price;
  if (body.price !== undefined) {
    if (body.price === null) {
      price = null;
    } else if (typeof body.price === "number" && Number.isFinite(body.price)) {
      price = Math.trunc(body.price);
    } else {
      return badRequest("Field `price` must be a number of emeralds.");
    }
    update.price = price;
  }
  if (priceMode !== "offers" && price === null) {
    return badRequest("Field `price` is required unless `priceMode` is `offers`.");
  }
  if (price !== null && (price <= 0 || price > TRADE_MAX_PRICE)) {
    return badRequest(`Field \`price\` must be between 1 and ${TRADE_MAX_PRICE} emeralds.`);
  }

  let contactIngame = row.contact_ingame;
  if (body.contactIngame !== undefined) {
    if (typeof body.contactIngame !== "boolean") {
      return badRequest("Field `contactIngame` must be a boolean.");
    }
    contactIngame = body.contactIngame;
    update.contact_ingame = contactIngame;
  }

  let contactDiscord = row.contact_discord;
  if (body.contactDiscord !== undefined) {
    if (body.contactDiscord === null || body.contactDiscord === "") {
      contactDiscord = null;
    } else if (typeof body.contactDiscord === "string") {
      contactDiscord = validateDiscordHandle(body.contactDiscord);
      if (!contactDiscord) {
        return badRequest("Field `contactDiscord` is not a valid Discord handle.");
      }
    } else {
      return badRequest("Field `contactDiscord` must be a string.");
    }
    update.contact_discord = contactDiscord;
  }
  if (!contactIngame && !contactDiscord) {
    return badRequest("Provide at least one contact method (in-game or Discord).");
  }

  if (body.note !== undefined) {
    if (body.note === null) {
      update.note = null;
    } else if (typeof body.note === "string") {
      update.note = sanitizeNote(body.note) || null;
    } else {
      return badRequest("Field `note` must be a string.");
    }
  }

  if (body.amount !== undefined) {
    if (
      typeof body.amount !== "number" ||
      !Number.isInteger(body.amount) ||
      body.amount < 1 ||
      body.amount > TRADE_MAX_AMOUNT
    ) {
      return badRequest(`Field \`amount\` must be between 1 and ${TRADE_MAX_AMOUNT}.`);
    }
    update.amount = body.amount;
  }

  if (Object.keys(update).length === 0) {
    return badRequest("Provide at least one field to update.");
  }

  return update;
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;

  const owned = await loadOwnedListing(request, id);
  if (!owned.ok) {
    return owned.response;
  }
  const { row } = owned;

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return badRequest("Invalid JSON body.");
  }

  const action = typeof body.action === "string" ? body.action : null;

  switch (action) {
    case "update": {
      const update = buildEditUpdate(row, body);
      if (update instanceof NextResponse) {
        return update;
      }
      if (typeof update.amount === "number" && update.amount !== 1 && row.item_id !== null) {
        const adminSupabase = createSupabaseAdminClient();
        const { data: itemTypeRow, error: itemTypeError } = await adminSupabase
          .from("items")
          .select("official_type:official_data->>type")
          .eq("id", row.item_id)
          .maybeSingle<{ official_type: string | null }>();

        if (itemTypeError) {
          console.error("Failed to check item type for trade listing update:", itemTypeError);
          return NextResponse.json({ error: "Failed to update listing." }, { status: 500 });
        }

        if (isGearTypeString(itemTypeRow?.official_type ?? null)) {
          return badRequest("Gear listings must have an amount of 1.");
        }
      }
      return applyListingUpdate(row.id, update);
    }

    case "sold":
    case "cancel": {
      if (row.status !== "active") {
        return NextResponse.json(
          { error: "Only active listings can be marked sold or cancelled." },
          { status: 409 }
        );
      }
      return applyListingUpdate(row.id, {
        status: action === "sold" ? "sold" : "cancelled",
      });
    }

    case "bump": {
      if (row.status !== "active") {
        return NextResponse.json(
          { error: "Only active listings can be bumped." },
          { status: 409 }
        );
      }

      const lastBumpMs = new Date(row.bumped_at ?? row.created_at).getTime();
      const cooldownMs = TRADE_BUMP_COOLDOWN_HOURS * 60 * 60 * 1000;
      const elapsedMs = Date.now() - lastBumpMs;
      if (elapsedMs < cooldownMs) {
        const retryAfterSeconds = Math.ceil((cooldownMs - elapsedMs) / 1000);
        return NextResponse.json(
          { error: "Listing was bumped recently.", retryAfterSeconds },
          { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
        );
      }

      const now = Date.now();
      return applyListingUpdate(row.id, {
        bumped_at: new Date(now).toISOString(),
        expires_at: new Date(
          now + TRADE_LISTING_EXPIRY_DAYS * 24 * 60 * 60 * 1000
        ).toISOString(),
      });
    }

    case "relist": {
      if (row.status === "active") {
        return NextResponse.json(
          { error: "Listing is already active." },
          { status: 409 }
        );
      }

      const adminSupabase = createSupabaseAdminClient();
      const { count: activeCount, error: countError } = await adminSupabase
        .from("market_listings")
        .select("id", { count: "exact", head: true })
        .eq("user_id", owned.userId)
        .eq("status", "active")
        .gt("expires_at", new Date().toISOString());

      if (countError) {
        console.error("Failed to count active trade listings for relist:", countError);
        return NextResponse.json({ error: "Failed to update listing." }, { status: 500 });
      }

      if ((activeCount ?? 0) >= TRADE_MAX_ACTIVE_LISTINGS) {
        return NextResponse.json(
          { error: `You can have at most ${TRADE_MAX_ACTIVE_LISTINGS} active listings.` },
          { status: 409 }
        );
      }

      return applyListingUpdate(row.id, {
        status: "active",
        bumped_at: null,
        expires_at: new Date(
          Date.now() + TRADE_LISTING_EXPIRY_DAYS * 24 * 60 * 60 * 1000
        ).toISOString(),
      });
    }

    default:
      return badRequest(
        "Field `action` must be `update`, `sold`, `cancel`, `bump`, or `relist`."
      );
  }
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  const { id } = await params;

  const owned = await loadOwnedListing(request, id);
  if (!owned.ok) {
    return owned.response;
  }

  const adminSupabase = createSupabaseAdminClient();
  const { error } = await adminSupabase
    .from("market_listings")
    .delete()
    .eq("id", owned.row.id);

  if (error) {
    console.error("Failed to delete trade listing:", error);
    return NextResponse.json({ error: "Failed to delete listing." }, { status: 500 });
  }

  return NextResponse.json({ listing: mapTradeListingRow(owned.row) });
}
