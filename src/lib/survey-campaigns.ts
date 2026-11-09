export const SURVEY_RENDERERS = [
  "usefulness",
  "discovery",
  "feature-interest-trademarket",
] as const;

export type SurveyRenderer = (typeof SURVEY_RENDERERS)[number];

export type SurveyCampaignId =
  | "usefulness-v1"
  | "user-info-discovery-v1"
  | "feature-interest-trademarket-v1";

export type SurveyCampaign = {
  id: SurveyCampaignId;
  surveyType: "usefulness" | "user_info" | "feature_interest";
  title: string;
  enabled: boolean;
  priority: number;
  cooldownDays: number;
  renderer: SurveyRenderer;
  posthogCampaignId: string;
  legacySurveyName?: string;
  audience?: {
    triggerReasons?: string[];
    pageTypes?: string[];
  };
};

function envFlag(value: string | undefined, defaultValue: boolean): boolean {
  if (value === undefined) {
    return defaultValue;
  }

  return value !== "false" && value !== "0";
}

export const SURVEY_CAMPAIGNS = [
  {
    id: "usefulness-v1",
    surveyType: "usefulness",
    title: "Usefulness pulse",
    enabled: envFlag(process.env.NEXT_PUBLIC_SURVEY_USEFULNESS_ENABLED, true),
    priority: 10,
    cooldownDays: 14,
    renderer: "usefulness",
    posthogCampaignId: "usefulness-v1",
    legacySurveyName: "usefulness",
  },
  {
    id: "user-info-discovery-v1",
    surveyType: "user_info",
    title: "User info discovery",
    enabled: envFlag(process.env.NEXT_PUBLIC_SURVEY_USER_INFO_ENABLED, true),
    priority: 20,
    cooldownDays: 30,
    renderer: "discovery",
    posthogCampaignId: "user-info-discovery-v1",
    legacySurveyName: "discovery",
  },
  {
    id: "feature-interest-trademarket-v1",
    surveyType: "feature_interest",
    title: "Trademarket interest gauge",
    enabled: envFlag(process.env.NEXT_PUBLIC_SURVEY_FEATURE_TRADEMARKET_ENABLED, false),
    priority: 30,
    cooldownDays: 30,
    renderer: "feature-interest-trademarket",
    posthogCampaignId: "feature-interest-trademarket-v1",
    audience: {
      triggerReasons: ["saved_item", "two_searches", "two_item_views", "filter_or_sort"],
      pageTypes: ["market", "item", "saved"],
    },
  },
] as const satisfies readonly SurveyCampaign[];

export function getSurveyCampaign(campaignId: string): SurveyCampaign | null {
  return SURVEY_CAMPAIGNS.find((campaign) => campaign.id === campaignId) ?? null;
}

export function isSurveyCampaignEnabled(campaignId: SurveyCampaignId): boolean {
  return getSurveyCampaign(campaignId)?.enabled ?? false;
}

export function getSurveyTrackingProperties(campaign: SurveyCampaign) {
  return {
    campaign_id: campaign.posthogCampaignId,
    survey_campaign_id: campaign.id,
    survey_type: campaign.surveyType,
    survey: campaign.legacySurveyName ?? campaign.surveyType,
  };
}
