import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import type { SurveyCampaign } from "@/lib/survey-campaigns";

export type SurveyRecordResult = {
  success: boolean;
  supabaseOk: boolean;
  discordOk: boolean;
};

type GenericSurveyContext = {
  pathname?: string;
  pageType?: string;
  triggerReason?: string | null;
  sessionAgeSeconds?: number;
  activeSessionSeconds?: number;
};

export function isSurveyConfigured(): boolean {
  const hasDiscord = Boolean(process.env.DISCORD_SURVEY_RESPONSE_WEBHOOK_URL);
  const hasSupabase = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
  return hasDiscord || hasSupabase;
}

async function insertSurveyRow(
  table: string,
  row: Record<string, unknown>
): Promise<boolean> {
  try {
    const supabase = createSupabaseAdminClient();
    const { error } = await supabase.from(table).insert(row);

    if (error) {
      console.error(`Failed to insert survey response into ${table}`, error);
      return false;
    }

    return true;
  } catch (error) {
    console.error(`Supabase client unavailable for ${table}`, error);
    return false;
  }
}

async function sendDiscordNotification(payload: object): Promise<boolean> {
  const webhookUrl = process.env.DISCORD_SURVEY_RESPONSE_WEBHOOK_URL;
  if (!webhookUrl) {
    return false;
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error("Discord webhook request failed", response.status, errorBody);
      return false;
    }

    return true;
  } catch (error) {
    console.error("Discord webhook request failed", error);
    return false;
  }
}

async function recordSurveyResponse(
  supabaseInsert: () => Promise<boolean>,
  discordPayload: object
): Promise<SurveyRecordResult> {
  const [supabaseOk, discordOk] = await Promise.all([
    supabaseInsert(),
    sendDiscordNotification(discordPayload),
  ]);

  return {
    success: supabaseOk || discordOk,
    supabaseOk,
    discordOk,
  };
}

function formatFieldLabel(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatFieldValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value.map((item) => String(item)).join(", ").slice(0, 1000) || "None";
  }

  if (value === null || value === undefined || value === "") {
    return "None";
  }

  if (typeof value === "object") {
    return JSON.stringify(value).slice(0, 1000);
  }

  return String(value).slice(0, 1000);
}

function buildGenericSurveyFields(
  response: Record<string, unknown>,
  context?: GenericSurveyContext
) {
  const responseFields = Object.entries(response).slice(0, 8).map(([key, value]) => ({
    name: formatFieldLabel(key),
    value: formatFieldValue(value),
  }));

  if (!context) {
    return responseFields;
  }

  return [
    ...responseFields,
    {
      name: "Context",
      value: [
        context.pageType ? `Page: ${context.pageType}` : null,
        context.triggerReason ? `Trigger: ${context.triggerReason}` : null,
        context.pathname ? `Path: ${context.pathname}` : null,
      ]
        .filter(Boolean)
        .join("\n")
        .slice(0, 1000) || "None",
    },
  ];
}

export async function recordGenericSurveyResponse(
  campaign: SurveyCampaign,
  response: Record<string, unknown>,
  context?: GenericSurveyContext
): Promise<SurveyRecordResult> {
  return recordSurveyResponse(
    () =>
      insertSurveyRow("survey_responses", {
        campaign_id: campaign.id,
        survey_type: campaign.surveyType,
        response,
        context: context ?? {},
      }),
    {
      embeds: [
        {
          title: campaign.title,
          description: `A user completed **${campaign.surveyType}** campaign \`${campaign.id}\`.`,
          color: 0x00aa88,
          fields: buildGenericSurveyFields(response, context),
          timestamp: new Date().toISOString(),
        },
      ],
    }
  );
}

function usefulnessReasonLabel(reason: string): string {
  switch (reason) {
    case "price_accuracy":
      return "Prices felt off";
    case "missing_listings":
      return "Listings were missing";
    case "mobile_performance":
      return "Mobile was slow";
    case "hard_to_navigate":
      return "Hard to navigate";
    case "confusing_values":
      return "Values were unclear";
    case "other":
      return "Other";
    default:
      return reason;
  }
}

export async function recordUsefulnessSurvey(
  rating: number,
  reason?: string,
  reasonDetail?: string
): Promise<SurveyRecordResult> {
  const fields = [{ name: "Rating", value: `${rating}/5` }];
  if (reason) {
    fields.push({ name: "Reason", value: usefulnessReasonLabel(reason) });
  }
  if (reasonDetail) {
    fields.push({ name: "Details", value: reasonDetail.slice(0, 1000) });
  }

  return recordSurveyResponse(
    () =>
      insertSurveyRow("usefulness_survey_responses", {
        rating,
        reason: reason ?? null,
        reason_detail: reasonDetail ?? null,
      }),
    {
      embeds: [
        {
          title: "Usefulness Survey",
          description: `A user rated the site **${rating}/5** for usefulness.`,
          color: rating >= 4 ? 0x00ff00 : rating >= 3 ? 0xffaa00 : 0xff0000,
          fields,
          timestamp: new Date().toISOString(),
        },
      ],
    }
  );
}

function discoverySourceLabel(source: string): string {
  switch (source) {
    case "discord":
      return "Discord";
    case "google":
      return "Google";
    case "ingame":
      return "In-game";
    case "friend":
      return "Friend";
    default:
      return "Other";
  }
}

export async function recordDiscoverySurvey(
  source: string,
  otherDetail?: string
): Promise<SurveyRecordResult> {
  const fields = [{ name: "Source", value: discoverySourceLabel(source) }];
  if (source === "other" && otherDetail) {
    fields.push({ name: "Details", value: otherDetail.slice(0, 1000) });
  }

  return recordSurveyResponse(
    () =>
      insertSurveyRow("discovery_survey_responses", {
        source,
        other_detail: source === "other" ? otherDetail ?? null : null,
      }),
    {
      embeds: [
        {
          title: "Discovery Survey",
          description: "A returning user shared how they found the site.",
          color: 0x5865f2,
          fields,
          timestamp: new Date().toISOString(),
        },
      ],
    }
  );
}

export async function recordExtendedSurvey(
  primaryUse: string,
  improvement: string,
  wouldRecommend: string,
  contact?: string
): Promise<SurveyRecordResult> {
  const recommendationLabel =
    wouldRecommend === "yes" ? "Yes" : wouldRecommend === "maybe" ? "Maybe" : "No";

  const fields = [
    { name: "Primary use", value: primaryUse.slice(0, 1000) },
    { name: "Improvement idea", value: improvement.slice(0, 1000) },
    { name: "Would recommend", value: recommendationLabel },
  ];
  if (contact) {
    fields.push({ name: "Contact", value: contact.slice(0, 1000) });
  }

  return recordSurveyResponse(
    () =>
      insertSurveyRow("extended_survey_responses", {
        primary_use: primaryUse,
        improvement,
        would_recommend: wouldRecommend,
        contact: contact ?? null,
      }),
    {
      embeds: [
        {
          title: "Extended Survey",
          description: "A user completed the optional 30-second follow-up survey.",
          color: 0x00aa88,
          fields,
          timestamp: new Date().toISOString(),
        },
      ],
    }
  );
}
