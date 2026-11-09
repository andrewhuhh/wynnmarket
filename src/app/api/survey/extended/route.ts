import { NextResponse } from "next/server";
import { isSurveyCampaignEnabled } from "@/lib/survey-campaigns";
import { isSurveyConfigured, recordExtendedSurvey } from "@/lib/survey-responses";

type ExtendedPayload = {
  primaryUse?: string;
  improvement?: string;
  wouldRecommend?: string;
  contact?: string;
};

const VALID_RECOMMENDATIONS = ["yes", "maybe", "no"] as const;
const MAX_CONTACT_LENGTH = 200;

export async function POST(request: Request) {
  if (!isSurveyCampaignEnabled("user-info-discovery-v1")) {
    return NextResponse.json({ error: "Survey campaign is disabled." }, { status: 404 });
  }

  if (!isSurveyConfigured()) {
    return NextResponse.json(
      { error: "Survey system not configured" },
      { status: 503 }
    );
  }

  let payload: ExtendedPayload;

  try {
    payload = (await request.json()) as ExtendedPayload;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const primaryUse = typeof payload.primaryUse === "string" ? payload.primaryUse.trim() : "";
  const improvement = typeof payload.improvement === "string" ? payload.improvement.trim() : "";
  const wouldRecommend =
    typeof payload.wouldRecommend === "string" ? payload.wouldRecommend.trim().toLowerCase() : "";

  if (!primaryUse || !improvement) {
    return NextResponse.json(
      { error: "Primary use and improvement fields are required." },
      { status: 400 }
    );
  }

  if (!VALID_RECOMMENDATIONS.includes(wouldRecommend as (typeof VALID_RECOMMENDATIONS)[number])) {
    return NextResponse.json({ error: "Invalid recommendation value." }, { status: 400 });
  }

  const contactRaw = typeof payload.contact === "string" ? payload.contact.trim() : "";
  if (contactRaw.length > MAX_CONTACT_LENGTH) {
    return NextResponse.json(
      { error: `Contact must be ${MAX_CONTACT_LENGTH} characters or fewer.` },
      { status: 400 }
    );
  }
  const contactValue = contactRaw || undefined;

  const result = await recordExtendedSurvey(
    primaryUse,
    improvement,
    wouldRecommend,
    contactValue
  );

  if (!result.success) {
    return NextResponse.json({ error: "Failed to record survey response." }, { status: 502 });
  }

  return NextResponse.json({ success: true });
}
