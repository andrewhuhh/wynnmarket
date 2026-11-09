"use client";

import { useEffect, useMemo, useReducer, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  hasUsefulnessSurveySuppression,
  setUsefulnessSurveyDismissalCooldown,
  setUsefulnessSurveyCookie,
} from "@/lib/usefulness-survey-cookie";
import { markUsefulnessCompletedThisSession } from "@/lib/survey-session";
import { trackEvent } from "@/lib/analytics";
import { useSurveyEligibility } from "@/lib/survey-eligibility";
import type { SurveyCampaign } from "@/lib/survey-campaigns";
import { getSurveyTrackingProperties } from "@/lib/survey-campaigns";
import {
  setSurveyCampaignCompleted,
  setSurveyCampaignDismissalCooldown,
} from "@/lib/survey-participation";

const RATINGS = [1, 2, 3, 4, 5] as const;
const LOW_RATING_REASONS = [
  { value: "price_accuracy", label: "Prices felt off" },
  { value: "missing_listings", label: "Listings were missing" },
  { value: "mobile_performance", label: "Mobile was slow" },
  { value: "hard_to_navigate", label: "Hard to navigate" },
  { value: "confusing_values", label: "Values were unclear" },
  { value: "other", label: "Other" },
] as const;

type SurveyRating = (typeof RATINGS)[number];
type LowRatingReason = (typeof LOW_RATING_REASONS)[number]["value"];

interface UsefulnessSurveyState {
  visible: boolean;
  isSubmitting: boolean;
  selectedRating: SurveyRating | null;
  selectedReason: LowRatingReason | null;
  reasonDetail: string;
}

type UsefulnessSurveyAction =
  | { type: "show" }
  | { type: "hide" }
  | { type: "submitting"; value: boolean }
  | { type: "select-rating"; rating: SurveyRating }
  | { type: "reason"; value: LowRatingReason | null }
  | { type: "detail"; value: string };

const initialUsefulnessSurveyState: UsefulnessSurveyState = {
  visible: false,
  isSubmitting: false,
  selectedRating: null,
  selectedReason: null,
  reasonDetail: "",
};

function usefulnessSurveyReducer(
  state: UsefulnessSurveyState,
  action: UsefulnessSurveyAction
): UsefulnessSurveyState {
  if (action.type === "show") return { ...state, visible: true };
  if (action.type === "hide") return { ...state, visible: false };
  if (action.type === "submitting") return { ...state, isSubmitting: action.value };
  if (action.type === "select-rating") {
    return {
      ...state,
      selectedRating: action.rating,
      selectedReason: null,
      reasonDetail: "",
    };
  }
  if (action.type === "reason") return { ...state, selectedReason: action.value };
  return { ...state, reasonDetail: action.value };
}

export function UsefulnessSurvey({
  campaign,
  onFinished,
}: {
  campaign?: SurveyCampaign;
  onFinished?: () => void;
}) {
  const surveyRef = useRef<HTMLDialogElement>(null);
  const [state, dispatch] = useReducer(
    usefulnessSurveyReducer,
    initialUsefulnessSurveyState
  );
  const { visible, isSubmitting, selectedRating, selectedReason, reasonDetail } = state;
  const surveyEligibility = useSurveyEligibility();
  const trackingProperties = useMemo(
    () => ({
      ...(campaign ? getSurveyTrackingProperties(campaign) : { survey: "usefulness" }),
      ...surveyEligibility.trackingProperties,
    }),
    [campaign, surveyEligibility.trackingProperties]
  );

  useEffect(() => {
    if (!surveyEligibility.eligible || visible || hasUsefulnessSurveySuppression()) {
      return;
    }

    trackEvent("survey_shown", trackingProperties);
    // react-doctor-disable-next-line react-doctor/no-chain-state-updates -- Visibility changes after eligibility is confirmed and the impression is tracked once.
    dispatch({ type: "show" });
  }, [surveyEligibility, trackingProperties, visible]);

  const dismiss = () => {
    setUsefulnessSurveyDismissalCooldown();
    if (campaign) {
      setSurveyCampaignDismissalCooldown(campaign.id, campaign.cooldownDays);
    }
    markUsefulnessCompletedThisSession();
    trackEvent("survey_dismissed", trackingProperties);
    dispatch({ type: "hide" });
    onFinished?.();
  };

  const completeSurvey = (rating: SurveyRating) => {
    setUsefulnessSurveyCookie(`rated-${rating}`);
    if (campaign) {
      setSurveyCampaignCompleted(campaign.id, `rated-${rating}`);
    }
    markUsefulnessCompletedThisSession();
    trackEvent(
      "survey_completed",
      {
        ...trackingProperties,
        rating,
        low_rating_reason: selectedReason,
        has_reason_detail: reasonDetail.trim().length > 0,
      },
      { createPersonProfile: true }
    );
    dispatch({ type: "submitting", value: false });
    dispatch({ type: "hide" });
    onFinished?.();
  };

  const submitRating = async (
    rating: SurveyRating,
    reason?: LowRatingReason,
    detail?: string
  ) => {
    if (isSubmitting) {
      return;
    }

    dispatch({ type: "select-rating", rating });
    dispatch({ type: "submitting", value: true });

    try {
      await fetch("/api/survey/usefulness", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          rating,
          reason,
          reasonDetail: detail?.trim() || undefined,
        }),
      });
    } catch {
      // Still close the survey so users are not blocked by network errors.
    } finally {
      completeSurvey(rating);
    }
  };

  const handleRatingClick = (rating: SurveyRating) => {
    dispatch({ type: "select-rating", rating });

    if (rating >= 4) {
      void submitRating(rating);
    }
  };

  const submitLowRating = () => {
    if (selectedRating === null || selectedRating >= 4) {
      return;
    }

    void submitRating(selectedRating, selectedReason ?? undefined, reasonDetail);
  };

  const showReasonStep = selectedRating !== null && selectedRating <= 3;

  useEffect(() => {
    if (!visible || !surveyRef.current) {
      document.documentElement.style.setProperty("--mobile-survey-clearance", "0px");
      return;
    }

    const updateSurveyClearance = () => {
      document.documentElement.style.setProperty(
        "--mobile-survey-clearance",
        `calc(${surveyRef.current?.offsetHeight ?? 0}px + 0.75rem)`,
      );
    };

    updateSurveyClearance();

    const resizeObserver = new ResizeObserver(updateSurveyClearance);
    resizeObserver.observe(surveyRef.current);
    window.addEventListener("resize", updateSurveyClearance);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", updateSurveyClearance);
      document.documentElement.style.setProperty("--mobile-survey-clearance", "0px");
    };
  }, [visible, showReasonStep]);

  if (!visible) {
    return null;
  }

  return (
    <dialog
      open
      ref={surveyRef}
      aria-labelledby="usefulness-survey-title"
      aria-describedby="usefulness-survey-description"
      className={cn(
        "fixed bottom-[var(--mobile-overlay-gutter)] left-1/2 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 xl:bottom-4",
        "rounded-lg border border-border bg-background/95 p-4 shadow-lg backdrop-blur-sm",
        "animate-in fade-in-0 slide-in-from-bottom-4 duration-300",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p id="usefulness-survey-title" className="text-sm font-medium text-foreground">
            Quick question
          </p>
          {showReasonStep ? (
            <p id="usefulness-survey-description" className="text-sm text-muted-foreground text-pretty">
              What made it less useful?
            </p>
          ) : (
            <p id="usefulness-survey-description" className="text-sm text-muted-foreground text-pretty">
              How useful is this website to you?
            </p>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted-foreground"
          onClick={dismiss}
          disabled={isSubmitting}
          aria-label="Dismiss survey"
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        {RATINGS.map((rating) => (
          <Button
            key={rating}
            type="button"
            variant={selectedRating === rating ? "default" : "outline"}
            size="sm"
            className="min-w-0 flex-1 px-0"
            onClick={() => handleRatingClick(rating)}
            disabled={isSubmitting}
            aria-label={`Rate ${rating} out of 5`}
          >
            {rating}
          </Button>
        ))}
      </div>

      <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Not useful</span>
        <span>Very useful</span>
      </div>

      {showReasonStep ? (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2">
            {LOW_RATING_REASONS.map((reason) => (
              <Button
                key={reason.value}
                type="button"
                variant={selectedReason === reason.value ? "default" : "outline"}
                size="sm"
                className="h-auto min-h-8 whitespace-normal px-2 py-1.5 text-xs"
                onClick={() => dispatch({ type: "reason", value: reason.value })}
                disabled={isSubmitting}
              >
                {reason.label}
              </Button>
            ))}
          </div>
          <Textarea
            value={reasonDetail}
            onChange={(event) =>
              dispatch({ type: "detail", value: event.target.value.slice(0, 300) })
            }
            placeholder="Optional detail"
            className="min-h-20 text-sm"
            disabled={isSubmitting}
            maxLength={300}
          />
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => selectedRating && void submitRating(selectedRating)}
              disabled={isSubmitting}
            >
              Skip
            </Button>
            <Button type="button" size="sm" onClick={submitLowRating} disabled={isSubmitting}>
              Submit
            </Button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
