import { InteractionResponseType, InteractionType, verifyKey } from "discord-interactions";
import { after, NextResponse } from "next/server";
import { checkApiRateLimit } from "@/lib/api-rate-limit";
import {
  getCommunityItemPrice,
  parseStatRollsInput,
  predictCommunityItemPrice,
  type CommunityItemRef,
} from "@/lib/community-market";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { formatPrice, timeAgo } from "@/lib/utils";

export const runtime = "nodejs";

type DiscordOption = {
  name: string;
  type: number;
  value?: string | number | boolean;
  options?: DiscordOption[];
};

type DiscordInteraction = {
  type: number;
  token?: string;
  guild_id?: string;
  data?: {
    name?: string;
    options?: DiscordOption[];
  };
  member?: {
    user?: {
      id?: string;
    };
  };
  user?: {
    id?: string;
  };
};

const MAX_NOTES_LENGTH = 200;
const HISTORY_LIMIT_DEFAULT = 5;
const HISTORY_LIMIT_MAX = 10;
const DISCORD_RATE_LIMIT_DEFAULT_MAX = 12;
const DISCORD_RATE_LIMIT_WINDOW_SECONDS = 60;
const DISCORD_ITEM_RATE_LIMIT_DEFAULT_MAX = 8;

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status });
}

function commandResponse(content: string, ephemeral = true) {
  return jsonResponse({
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      content,
      flags: ephemeral ? 64 : undefined,
    },
  });
}

function deferredResponse(ephemeral = true) {
  return jsonResponse({
    type: InteractionResponseType.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
    data: {
      flags: ephemeral ? 64 : undefined,
    },
  });
}

async function readCommandContent(response: NextResponse) {
  const body = (await response.json().catch(() => null)) as
    | { data?: { content?: string } }
    | null;
  return body?.data?.content ?? "Done.";
}

async function editOriginalInteractionResponse(interaction: DiscordInteraction, content: string) {
  const applicationId = process.env.DISCORD_APPLICATION_ID;
  if (!applicationId || !interaction.token) {
    console.error("Cannot edit Discord deferred response; missing application id or token", {
      hasApplicationId: Boolean(applicationId),
      hasToken: Boolean(interaction.token),
    });
    return;
  }

  const response = await fetch(
    `https://discord.com/api/v10/webhooks/${applicationId}/${interaction.token}/messages/@original`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    }
  );

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    console.error("Failed to edit Discord deferred response", response.status, body);
  }
}

function deferCommand(
  interaction: DiscordInteraction,
  task: () => Promise<NextResponse>,
  ephemeral = true
) {
  after(async () => {
    try {
      const response = await task();
      await editOriginalInteractionResponse(
        interaction,
        await readCommandContent(response)
      );
    } catch (error) {
      console.error("Deferred Discord Silverbull command failed", error);
      await editOriginalInteractionResponse(
        interaction,
        "Silverbull command failed. Check server logs."
      );
    }
  });

  return deferredResponse(ephemeral);
}

function getAllowedAdminIds() {
  return new Set(
    (process.env.SILVERBULL_ADMIN_DISCORD_IDS ?? "")
      .split(",")
      .flatMap((id) => {
        const trimmed = id.trim();
        return trimmed ? [trimmed] : [];
      })
  );
}

function getDiscordRateLimitMax() {
  const parsed = Number.parseInt(
    process.env.DISCORD_COMMUNITY_RATE_LIMIT_MAX ?? "",
    10
  );
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DISCORD_RATE_LIMIT_DEFAULT_MAX;
}

function getDiscordItemRateLimitMax() {
  const parsed = Number.parseInt(
    process.env.DISCORD_COMMUNITY_ITEM_RATE_LIMIT_MAX ?? "",
    10
  );
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DISCORD_ITEM_RATE_LIMIT_DEFAULT_MAX;
}

function getUserId(interaction: DiscordInteraction) {
  return interaction.member?.user?.id ?? interaction.user?.id ?? null;
}

function getInteractionScope(interaction: DiscordInteraction) {
  return interaction.guild_id ? `guild:${interaction.guild_id}` : "dm";
}

function getSubcommand(options: DiscordOption[] = []) {
  return options.find((option) => option.type === 1);
}

function getOption(options: DiscordOption[] = [], name: string) {
  return options.find((option) => option.name === name);
}

function formatEmeralds(value: number) {
  return `${Math.round(value).toLocaleString("en-US")} emeralds`;
}

function formatCompactEmeralds(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return "unknown";
  }
  return `${formatPrice(value)} (${Math.round(value).toLocaleString("en-US")} E)`;
}

function formatSuggestions(suggestions: CommunityItemRef[] | undefined) {
  if (!suggestions?.length) return "";
  return `\nDid you mean: ${suggestions
    .map((item) => `\`${item.displayName}\``)
    .join(", ")}?`;
}

function formatTimestamp(value: string | null | undefined) {
  if (!value) return "unknown time";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "unknown time";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

async function handleSetCommand(options: DiscordOption[], userId: string) {
  console.info("Discord Silverbull set command received", { userId });
  const priceOption = getOption(options, "price");
  const notesOption = getOption(options, "notes");
  const price = typeof priceOption?.value === "number" ? priceOption.value : NaN;

  if (!Number.isFinite(price) || price <= 0) {
    return commandResponse("Price must be a positive number of emeralds.");
  }

  const notes =
    typeof notesOption?.value === "string"
      ? notesOption.value.trim().slice(0, MAX_NOTES_LENGTH)
      : null;

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("silverbull_share_prices")
    .insert({
      emeralds_per_share: Math.round(price),
      logged_at: new Date().toISOString(),
      source: `discord:${userId}`,
      notes,
    })
    .select("emeralds_per_share, logged_at, created_at")
    .single();

  if (error) {
    console.error("Failed to update Silverbull share price", error);
    return commandResponse("Failed to update Silverbull share price.");
  }

  return commandResponse(
    `Silverbull Share price updated to **${formatEmeralds(
      data.emeralds_per_share
    )}**.\nLogged at: ${formatTimestamp(data.logged_at ?? data.created_at)}`
  );
}

async function handleCurrentCommand() {
  console.info("Discord Silverbull current command received");
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("silverbull_share_prices")
    .select("emeralds_per_share, logged_at, source, notes, created_at")
    .order("logged_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("Failed to fetch current Silverbull share price", error);
    return commandResponse("Failed to fetch the current Silverbull share price.");
  }

  if (!data) {
    return commandResponse("No Silverbull Share price has been logged yet.");
  }

  const notes = data.notes ? `\nNotes: ${data.notes}` : "";
  return commandResponse(
    `Current Silverbull Share price: **${formatEmeralds(
      data.emeralds_per_share
    )}**\nLast updated: ${formatTimestamp(data.logged_at ?? data.created_at)}${notes}`,
    false
  );
}

async function handleHistoryCommand(options: DiscordOption[]) {
  console.info("Discord Silverbull history command received");
  const limitOption = getOption(options, "limit");
  const requestedLimit =
    typeof limitOption?.value === "number" ? Math.trunc(limitOption.value) : HISTORY_LIMIT_DEFAULT;
  const limit = Math.min(Math.max(requestedLimit, 1), HISTORY_LIMIT_MAX);

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("silverbull_share_prices")
    .select("emeralds_per_share, logged_at, source, notes, created_at")
    .order("logged_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("Failed to fetch Silverbull share price history", error);
    return commandResponse("Failed to fetch Silverbull Share price history.");
  }

  if (!data?.length) {
    return commandResponse("No Silverbull Share prices have been logged yet.");
  }

  const lines = data.map((row, index) => {
    const notes = row.notes ? ` - ${row.notes}` : "";
    return `${index + 1}. ${formatEmeralds(row.emeralds_per_share)} (${formatTimestamp(
      row.logged_at ?? row.created_at
    )})${notes}`;
  });

  return commandResponse(
    `Recent Silverbull Share prices:\n${lines.join("\n")}`,
    false
  );
}

async function checkDiscordCommandRateLimit(
  interaction: DiscordInteraction,
  bucketName: string,
  maxRequests = getDiscordRateLimitMax()
) {
  const userId = getUserId(interaction) ?? "unknown-user";
  const supabase = createSupabaseAdminClient();

  return {
    maxRequests,
    result: await checkApiRateLimit(
      supabase,
      `discord:${bucketName}:${getInteractionScope(interaction)}:${userId}`,
      maxRequests,
      DISCORD_RATE_LIMIT_WINDOW_SECONDS
    ),
  };
}

async function enforceDiscordCommandRateLimit(
  interaction: DiscordInteraction,
  bucketName: string,
  overrideMaxRequests?: number
) {
  try {
    const rateLimit = await checkDiscordCommandRateLimit(
      interaction,
      bucketName,
      overrideMaxRequests
    );
    if (rateLimit.result.allowed) {
      return null;
    }

    console.warn("Discord Silverbull command rate limited", {
      bucketName,
      scope: getInteractionScope(interaction),
      userId: getUserId(interaction),
      maxRequests: rateLimit.maxRequests,
      retryAfterSeconds: rateLimit.result.retryAfterSeconds,
    });
    return commandResponse(
      `Rate limit reached. Try again in ${rateLimit.result.retryAfterSeconds} seconds.`
    );
  } catch (error) {
    console.error("Failed to check Discord Silverbull command rate limit", error);
    return commandResponse("Rate limit check failed. Try again shortly.");
  }
}

async function handleItemPriceCommand(options: DiscordOption[]) {
  const itemOption = getOption(options, "item");
  const itemInput =
    typeof itemOption?.value === "string" ? itemOption.value.trim() : "";

  if (!itemInput) {
    return commandResponse("Provide an item name, for example `/price item: Collapse`.");
  }

  const result = await getCommunityItemPrice(itemInput);
  if (!result.ok) {
    return commandResponse(`${result.error}${formatSuggestions(result.suggestions)}`);
  }

  const { item, stats } = result.result;
  const lines = [
    `**${item.displayName}**${item.rarity ? ` - ${item.rarity}` : ""}`,
    `Market average: **${formatCompactEmeralds(stats.avg_price)}**`,
  ];

  if (stats.average_mid_80_percent_price) {
    lines.push(
      `Avg mid-80%: **${formatCompactEmeralds(stats.average_mid_80_percent_price)}**`
    );
  }
  if (stats.p50_price) {
    lines.push(`Median: **${formatCompactEmeralds(stats.p50_price)}**`);
  }
  if (stats.unidentified_average_mid_80_percent_price) {
    lines.push(
      `Unidentified avg mid-80%: **${formatCompactEmeralds(
        stats.unidentified_average_mid_80_percent_price
      )}**`
    );
  }
  if (stats.trend !== "insufficient_data") {
    lines.push(`30d trend: **${stats.trend}**`);
  }

  return commandResponse(lines.join("\n"), false);
}

async function handlePredictCommand(options: DiscordOption[]) {
  const itemOption = getOption(options, "item");
  const statsOption = getOption(options, "stats");
  const rerollsOption = getOption(options, "rerolls");
  const shinyOption = getOption(options, "shiny");
  const itemInput =
    typeof itemOption?.value === "string" ? itemOption.value.trim() : "";
  const statsInput =
    typeof statsOption?.value === "string" ? statsOption.value.trim() : "";

  if (!itemInput) {
    return commandResponse("Provide an item name.");
  }
  if (!statsInput) {
    return commandResponse(
      "Provide stat rolls like `spellDamage=92,mainAttackDamage=80`."
    );
  }

  const parsedRolls = parseStatRollsInput(statsInput);
  if (!parsedRolls.ok) {
    return commandResponse(parsedRolls.error);
  }

  const rerollCount =
    typeof rerollsOption?.value === "number" && Number.isFinite(rerollsOption.value)
      ? Math.max(0, Math.trunc(rerollsOption.value))
      : 0;

  const result = await predictCommunityItemPrice({
    item: itemInput,
    statRolls: parsedRolls.rolls,
    rerollCount,
    isShiny: shinyOption?.value === true,
  });

  if (!result.ok) {
    const requiredStats = result.requiredStats?.length
      ? `\nSupported stats: ${result.requiredStats.slice(0, 12).map((stat) => `\`${stat}\``).join(", ")}`
      : "";
    return commandResponse(
      `${result.error}${formatSuggestions(result.suggestions)}${requiredStats}`
    );
  }

  const { item, prediction, model } = result.result;
  const topContributions = prediction.contributions
    .filter((entry) => entry.impact.amountEmeralds !== 0)
    .sort(
      (a, b) =>
        Math.abs(b.impact.amountEmeralds) - Math.abs(a.impact.amountEmeralds)
    )
    .slice(0, 3)
    .map(
      (entry) =>
        `${entry.apiName} ${Math.round(entry.rollPercentage)}% (${entry.impact.amountEmeralds >= 0 ? "+" : ""}${formatPrice(entry.impact.amountEmeralds)})`
    );

  const lines = [
    `**${item.displayName}** prediction: **${formatCompactEmeralds(
      prediction.predictedPrice
    )}**`,
  ];

  if (prediction.baselinePrice) {
    lines.push(`Baseline: ${formatCompactEmeralds(prediction.baselinePrice)}`);
  }
  if (topContributions.length) {
    lines.push(`Top stat effects: ${topContributions.join(", ")}`);
  }
  lines.push(
    `Model: tier ${model.model_tier}, R² ${(model.r_squared ?? 0).toFixed(3)}, n=${model.sample_size?.toLocaleString("en-US") ?? "unknown"}`
  );
  if (model.updated_at) {
    lines.push(`Updated ${timeAgo(model.updated_at)}`);
  }

  return commandResponse(lines.join("\n"), false);
}

async function handleCommand(interaction: DiscordInteraction) {
  console.info("Discord command received", {
    name: interaction.data?.name,
    userId: getUserId(interaction),
    hasAdminIds: getAllowedAdminIds().size > 0,
  });
  const userId = getUserId(interaction);
  const allowedAdminIds = getAllowedAdminIds();

  if (interaction.data?.name === "price") {
    const rateLimitResponse = await enforceDiscordCommandRateLimit(
      interaction,
      "items:price",
      getDiscordItemRateLimitMax()
    );
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    return deferCommand(
      interaction,
      () => handleItemPriceCommand(interaction.data?.options ?? []),
      false
    );
  }

  if (interaction.data?.name === "predict") {
    const rateLimitResponse = await enforceDiscordCommandRateLimit(
      interaction,
      "items:predict",
      getDiscordItemRateLimitMax()
    );
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    return deferCommand(
      interaction,
      () => handlePredictCommand(interaction.data?.options ?? []),
      false
    );
  }

  if (interaction.data?.name !== "silverbull") {
    return commandResponse("Unknown command.");
  }

  const subcommand = getSubcommand(interaction.data.options);
  if (!subcommand) {
    return commandResponse("Use `/silverbull current`, `/silverbull set`, or `/silverbull history`.");
  }

  try {
    if (subcommand.name === "current" || subcommand.name === "history") {
      const rateLimitResponse = await enforceDiscordCommandRateLimit(
        interaction,
        `silverbull:${subcommand.name}`
      );
      if (rateLimitResponse) {
        return rateLimitResponse;
      }
    }

    if (subcommand.name === "set") {
      if (!userId || !allowedAdminIds.has(userId)) {
        return commandResponse("You are not allowed to manage Silverbull Share prices.");
      }

      return deferCommand(interaction, () =>
        handleSetCommand(subcommand.options ?? [], userId)
      );
    }
    if (subcommand.name === "current") {
      return deferCommand(interaction, () => handleCurrentCommand(), false);
    }
    if (subcommand.name === "history") {
      return deferCommand(
        interaction,
        () => handleHistoryCommand(subcommand.options ?? []),
        false
      );
    }
  } catch (error) {
    console.error("Discord Silverbull command failed", error);
    return commandResponse("Silverbull command failed. Check server logs.");
  }

  return commandResponse("Unknown Silverbull subcommand.");
}

export async function POST(request: Request) {
  const publicKey = process.env.DISCORD_PUBLIC_KEY;
  if (!publicKey) {
    console.error("Discord interactions missing DISCORD_PUBLIC_KEY");
    return jsonResponse({ error: "Discord interactions are not configured." }, 503);
  }

  const signature = request.headers.get("x-signature-ed25519");
  const timestamp = request.headers.get("x-signature-timestamp");
  const body = await request.text();

  if (
    !signature ||
    !timestamp ||
    !(await verifyKey(body, signature, timestamp, publicKey))
  ) {
    console.warn("Discord interaction rejected for invalid signature", {
      hasSignature: Boolean(signature),
      hasTimestamp: Boolean(timestamp),
      publicKeyLength: publicKey.length,
    });
    return jsonResponse({ error: "Invalid request signature." }, 401);
  }

  let interaction: DiscordInteraction;
  try {
    interaction = JSON.parse(body) as DiscordInteraction;
  } catch {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  if (interaction.type === InteractionType.PING) {
    console.info("Discord interaction ping received");
    return jsonResponse({ type: InteractionResponseType.PONG });
  }

  if (interaction.type === InteractionType.APPLICATION_COMMAND) {
    return handleCommand(interaction);
  }

  return commandResponse("Unsupported Discord interaction.");
}
