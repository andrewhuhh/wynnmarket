"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { SurveyCampaign } from "@/lib/survey-campaigns";
import { getSurveyTrackingProperties } from "@/lib/survey-campaigns";
import { setSurveyCampaignCompleted, setSurveyCampaignDismissalCooldown } from "@/lib/survey-participation";
import type { useSurveyEligibility } from "@/lib/survey-eligibility";
import { trackEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

type InterestLevel = "yes" | "maybe" | "no" | "";
type TradeIntent = "buy_requests" | "sell_offers" | "both" | "not_sure" | "";
type MainProblem =
  | "avoid_market_tax"
  | "find_rare_items"
  | "avoid_market_noise"
  | "negotiate_trades"
  | "other"
  | "";

type FeatureInterestSurveyState = {
  interestLevel: InterestLevel;
  tradeIntent: TradeIntent;
  mainProblem: MainProblem;
  detail: string;
  isSubmitting: boolean;
};

type SurveyStep = 0 | 1 | 2;
type CompletedFeatureInterestResponse = {
  interest_level: Exclude<InterestLevel, "">;
  trade_intent?: Exclude<TradeIntent, "">;
  main_problem?: Exclude<MainProblem, "">;
  detail?: string;
};

type FeatureInterestSurveyAction =
  | { type: "interest"; value: InterestLevel }
  | { type: "intent"; value: TradeIntent }
  | { type: "problem"; value: MainProblem }
  | { type: "detail"; value: string }
  | { type: "submitting"; value: boolean };

const initialState: FeatureInterestSurveyState = {
  interestLevel: "",
  tradeIntent: "",
  mainProblem: "",
  detail: "",
  isSubmitting: false,
};

const INTEREST_OPTIONS = [
  { value: "yes", label: "Yes" },
  { value: "maybe", label: "Maybe" },
  { value: "no", label: "No" },
] as const;

const TRADE_INTENT_OPTIONS = [
  { value: "buy_requests", label: "Buy requests" },
  { value: "sell_offers", label: "Sell offers" },
  { value: "both", label: "Both" },
  { value: "not_sure", label: "Not sure" },
] as const;

const PROBLEM_OPTIONS = [
  { value: "avoid_market_tax", label: "Avoid market tax" },
  { value: "find_rare_items", label: "Find rare items" },
  { value: "avoid_market_noise", label: "Less market noise" },
  { value: "negotiate_trades", label: "Negotiate trades" },
] as const;

function reducer(
  state: FeatureInterestSurveyState,
  action: FeatureInterestSurveyAction
): FeatureInterestSurveyState {
  if (action.type === "interest") return { ...state, interestLevel: action.value };
  if (action.type === "intent") return { ...state, tradeIntent: action.value };
  if (action.type === "problem") return { ...state, mainProblem: action.value };
  if (action.type === "submitting") return { ...state, isSubmitting: action.value };
  return { ...state, detail: action.value };
}

export function FeatureInterestSurvey({
  campaign,
  surveyEligibility,
  onFinished,
}: {
  campaign: SurveyCampaign;
  surveyEligibility: ReturnType<typeof useSurveyEligibility>;
  onFinished: () => void;
}) {
  const surveyRef = useRef<HTMLDialogElement>(null);
  const [state, dispatch] = useReducer(reducer, initialState);
  const [step, setStep] = useState<SurveyStep>(0);
  const [noteVisible, setNoteVisible] = useState(false);
  const trackingProperties = {
    ...getSurveyTrackingProperties(campaign),
    ...surveyEligibility.trackingProperties,
  };

  useEffect(() => {
    trackEvent("survey_shown", trackingProperties);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Impression should fire once when this campaign renderer mounts.
  }, []);

  useEffect(() => {
    if (!surveyRef.current) {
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
  }, []);

  const dismiss = () => {
    setSurveyCampaignDismissalCooldown(campaign.id, campaign.cooldownDays);
    trackEvent("survey_dismissed", {
      ...trackingProperties,
      survey_step: step + 1,
      interest_level: state.interestLevel || undefined,
      trade_intent: state.tradeIntent || undefined,
      main_problem: state.mainProblem || undefined,
      has_detail: state.detail.trim().length > 0,
    });
    onFinished();
  };

  const completeSurvey = async (response: CompletedFeatureInterestResponse) => {
    if (state.isSubmitting) {
      return;
    }

    dispatch({ type: "submitting", value: true });

    try {
      await fetch("/api/survey/responses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          campaignId: campaign.id,
          surveyType: campaign.surveyType,
          response,
          context: {
            pathname: surveyEligibility.trackingProperties.pathname,
            pageType: surveyEligibility.trackingProperties.page_type,
            triggerReason: surveyEligibility.trackingProperties.trigger_reason,
            sessionAgeSeconds: surveyEligibility.trackingProperties.session_age_seconds,
            activeSessionSeconds: surveyEligibility.trackingProperties.active_session_seconds,
          },
        }),
      });
    } catch {
      // Still mark completed locally so a failed webhook/database call does not nag the user.
    } finally {
      setSurveyCampaignCompleted(campaign.id);
      trackEvent(
        "survey_completed",
        {
          ...trackingProperties,
          interest_level: response.interest_level,
          trade_intent: response.trade_intent,
          main_problem: response.main_problem,
          has_detail: Boolean(response.detail),
        },
        { createPersonProfile: true }
      );
      dispatch({ type: "submitting", value: false });
      onFinished();
    }
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (
      state.isSubmitting ||
      !state.interestLevel ||
      !state.tradeIntent ||
      !state.mainProblem
    ) {
      return;
    }

    await completeSurvey({
      interest_level: state.interestLevel,
      trade_intent: state.tradeIntent,
      main_problem: state.mainProblem,
      detail: state.detail.trim() || undefined,
    });
  };

  const submitDisabled =
    state.isSubmitting ||
    !state.interestLevel ||
    !state.tradeIntent ||
    !state.mainProblem;

  return (
    <dialog
      open
      ref={surveyRef}
      aria-describedby="feature-interest-survey-description"
      className={cn(
        "fixed bottom-[var(--mobile-overlay-gutter)] left-1/2 z-[70] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 xl:bottom-4",
        "rounded-lg border border-border bg-background/95 p-4 shadow-lg backdrop-blur-sm",
        "animate-in fade-in-0 slide-in-from-bottom-4 duration-300",
      )}
    >
      <form className="space-y-3" onSubmit={submit} aria-busy={state.isSubmitting}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p id="feature-interest-survey-description" className="text-sm text-muted-foreground text-pretty">
              {step === 0
                ? "Would you use a player trade board for buy and sell requests?"
                : step === 1
                  ? "What kind of request would you post first?"
                  : "What should this solve for you?"}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="shrink-0 text-muted-foreground"
            onClick={dismiss}
            disabled={state.isSubmitting}
            aria-label="Dismiss survey"
          >
            <X className="size-4" />
          </Button>
        </div>

        {step === 0 && (
          <OptionGroup
            options={INTEREST_OPTIONS}
            selectedValue={state.interestLevel}
            onSelect={(value) => {
              dispatch({ type: "interest", value });
              trackEvent("survey_step_completed", {
                ...trackingProperties,
                survey_step: 1,
                interest_level: value,
              });
              if (value === "no") {
                void completeSurvey({ interest_level: value });
                return;
              }
              setStep(1);
            }}
            disabled={state.isSubmitting}
            columns={3}
          />
        )}

        {step === 1 && (
          <OptionGroup
            options={TRADE_INTENT_OPTIONS}
            selectedValue={state.tradeIntent}
            onSelect={(value) => {
              dispatch({ type: "intent", value });
              setStep(2);
              trackEvent("survey_step_completed", {
                ...trackingProperties,
                survey_step: 2,
                interest_level: state.interestLevel,
                trade_intent: value,
              });
            }}
            disabled={state.isSubmitting}
          />
        )}

        {step === 2 && (
          <div className="space-y-3">
            <OptionGroup
              options={PROBLEM_OPTIONS}
              selectedValue={state.mainProblem}
              onSelect={(value) => {
                dispatch({ type: "problem", value });
                setNoteVisible(false);
              }}
              disabled={state.isSubmitting}
              action={
                <Button
                  type="button"
                  variant={state.mainProblem === "other" ? "default" : "outline"}
                  size="sm"
                  className="col-span-2 h-auto min-h-8 whitespace-normal px-2 py-1.5 text-xs"
                  onClick={() => {
                    const nextVisible = state.mainProblem !== "other" || !noteVisible;
                    dispatch({ type: "problem", value: nextVisible ? "other" : "" });
                    setNoteVisible(nextVisible);
                  }}
                  disabled={state.isSubmitting}
                  aria-expanded={noteVisible}
                  aria-controls="feature-interest-survey-note"
                >
                  Other...
                </Button>
              }
            />

            {noteVisible && (
              <Textarea
                id="feature-interest-survey-note"
                value={state.detail}
                onChange={(event) =>
                  dispatch({ type: "detail", value: event.target.value.slice(0, 300) })
                }
                placeholder="What would make this worth using?"
                className="min-h-16 text-sm"
                disabled={state.isSubmitting}
                maxLength={300}
              />
            )}
          </div>
        )}

        {step === 2 && (
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={submitDisabled}>
              {state.isSubmitting ? "Sending..." : "Submit"}
            </Button>
          </div>
        )}
      </form>
    </dialog>
  );
}

function OptionGroup<T extends string>({
  options,
  selectedValue,
  onSelect,
  disabled,
  columns = 2,
  action,
}: {
  options: readonly { value: T; label: string }[];
  selectedValue: T | "";
  onSelect: (value: T) => void;
  disabled: boolean;
  columns?: 2 | 3;
  action?: React.ReactNode;
}) {
  return (
    <div>
      <div className={cn("grid gap-2", columns === 3 ? "grid-cols-3" : "grid-cols-2")}>
        {options.map((option) => (
          <Button
            key={option.value}
            type="button"
            variant={selectedValue === option.value ? "default" : "outline"}
            size="sm"
            className="h-auto min-h-8 whitespace-normal px-2 py-1.5 text-xs"
            onClick={() => onSelect(option.value)}
            disabled={disabled}
          >
            {option.label}
          </Button>
        ))}
        {action}
      </div>
    </div>
  );
}
