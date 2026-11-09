import { NextResponse } from "next/server";
import { DISCOVERY_SOURCES, type DiscoverySource } from "@/lib/discovery-survey-cookie";
import { isSurveyCampaignEnabled } from "@/lib/survey-campaigns";
import { isSurveyConfigured, recordDiscoverySurvey } from "@/lib/survey-responses";

type DiscoveryPayload = {
  source?: string;
  otherDetail?: string;
};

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

  let payload: DiscoveryPayload;

  try {
    payload = (await request.json()) as DiscoveryPayload;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const source = payload.source?.trim().toLowerCase();
  const otherDetail =
    typeof payload.otherDetail === "string" ? payload.otherDetail.trim() : "";

  if (!source || !DISCOVERY_SOURCES.includes(source as DiscoverySource)) {
    return NextResponse.json({ error: "Invalid discovery source." }, { status: 400 });
  }

  if (source === "other" && !otherDetail) {
    return NextResponse.json(
      { error: "Please share how you found the site when selecting Other." },
      { status: 400 }
    );
  }

  const result = await recordDiscoverySurvey(
    source,
    source === "other" ? otherDetail : undefined
  );

  if (!result.success) {
    return NextResponse.json({ error: "Failed to record survey response." }, { status: 502 });
  }

  return NextResponse.json({ success: true });
}
