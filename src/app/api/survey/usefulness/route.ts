import { NextResponse } from "next/server";
import { isSurveyCampaignEnabled } from "@/lib/survey-campaigns";
import { isSurveyConfigured, recordUsefulnessSurvey } from "@/lib/survey-responses";

type UsefulnessPayload = {
  rating?: number;
  reason?: string;
  reasonDetail?: string;
};

const VALID_LOW_RATING_REASONS = [
  "price_accuracy",
  "missing_listings",
  "mobile_performance",
  "hard_to_navigate",
  "confusing_values",
  "other",
] as const;
const MAX_REASON_DETAIL_LENGTH = 300;

export async function POST(request: Request) {
  if (!isSurveyCampaignEnabled("usefulness-v1")) {
    return NextResponse.json({ error: "Survey campaign is disabled." }, { status: 404 });
  }

  if (!isSurveyConfigured()) {
    return NextResponse.json(
      { error: "Survey system not configured" },
      { status: 503 }
    );
  }

  let payload: UsefulnessPayload;

  try {
    payload = (await request.json()) as UsefulnessPayload;
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const rating = payload.rating;

  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Rating must be an integer from 1 to 5." }, { status: 400 });
  }

  const reasonRaw = typeof payload.reason === "string" ? payload.reason.trim() : "";
  const reasonDetailRaw =
    typeof payload.reasonDetail === "string" ? payload.reasonDetail.trim() : "";

  let reason: string | undefined;
  let reasonDetail: string | undefined;

  if (rating <= 3) {
    if (
      reasonRaw &&
      !VALID_LOW_RATING_REASONS.includes(
        reasonRaw as (typeof VALID_LOW_RATING_REASONS)[number]
      )
    ) {
      return NextResponse.json({ error: "Invalid usefulness reason." }, { status: 400 });
    }

    if (reasonDetailRaw.length > MAX_REASON_DETAIL_LENGTH) {
      return NextResponse.json(
        { error: `Reason detail must be ${MAX_REASON_DETAIL_LENGTH} characters or fewer.` },
        { status: 400 }
      );
    }

    reason = reasonRaw || undefined;
    reasonDetail = reasonDetailRaw || undefined;
  }

  const result = await recordUsefulnessSurvey(rating, reason, reasonDetail);

  if (!result.success) {
    return NextResponse.json({ error: "Failed to record survey response." }, { status: 502 });
  }

  return NextResponse.json({ success: true });
}
