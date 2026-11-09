import { NextResponse } from "next/server";
import { getSurveyCampaign } from "@/lib/survey-campaigns";
import { isSurveyConfigured, recordGenericSurveyResponse } from "@/lib/survey-responses";

type SurveyResponsePayload = {
  campaignId?: string;
  surveyType?: string;
  response?: unknown;
  context?: {
    pathname?: unknown;
    pageType?: unknown;
    triggerReason?: unknown;
    sessionAgeSeconds?: unknown;
    activeSessionSeconds?: unknown;
  };
};

const MAX_RESPONSE_BYTES = 10_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function sanitizeContext(payload: SurveyResponsePayload["context"]) {
  if (!payload) {
    return undefined;
  }

  return {
    pathname: typeof payload.pathname === "string" ? payload.pathname.slice(0, 300) : undefined,
    pageType: typeof payload.pageType === "string" ? payload.pageType.slice(0, 80) : undefined,
    triggerReason:
      typeof payload.triggerReason === "string" ? payload.triggerReason.slice(0, 80) : null,
    sessionAgeSeconds:
      typeof payload.sessionAgeSeconds === "number" ? payload.sessionAgeSeconds : undefined,
    activeSessionSeconds:
      typeof payload.activeSessionSeconds === "number" ? payload.activeSessionSeconds : undefined,
  };
}

export async function POST(request: Request) {
  if (!isSurveyConfigured()) {
    return NextResponse.json(
      { error: "Survey system not configured" },
      { status: 503 }
    );
  }

  let payload: SurveyResponsePayload;

  try {
    payload = (await request.json()) as SurveyResponsePayload;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const campaignId = typeof payload.campaignId === "string" ? payload.campaignId : "";
  const campaign = getSurveyCampaign(campaignId);

  if (!campaign) {
    return NextResponse.json({ error: "Unknown survey campaign." }, { status: 400 });
  }

  if (!campaign.enabled) {
    return NextResponse.json({ error: "Survey campaign is disabled." }, { status: 404 });
  }

  if (payload.surveyType !== campaign.surveyType) {
    return NextResponse.json({ error: "Survey type does not match campaign." }, { status: 400 });
  }

  if (!isRecord(payload.response)) {
    return NextResponse.json({ error: "Response must be an object." }, { status: 400 });
  }

  if (JSON.stringify(payload.response).length > MAX_RESPONSE_BYTES) {
    return NextResponse.json(
      { error: "Survey response is too large." },
      { status: 400 }
    );
  }

  const result = await recordGenericSurveyResponse(
    campaign,
    payload.response,
    sanitizeContext(payload.context)
  );

  if (!result.success) {
    return NextResponse.json({ error: "Failed to record survey response." }, { status: 502 });
  }

  return NextResponse.json({ success: true });
}
