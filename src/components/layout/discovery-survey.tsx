"use client";

import { useEffect, useMemo, useReducer, useRef } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  DISCOVERY_SOURCES,
  DISCOVERY_SOURCE_LABELS,
  type DiscoverySource,
  hasDiscoverySurveySuppression,
  hasExtendedSurveyCookie,
  setDiscoverySurveyDismissalCooldown,
  setDiscoverySurveyCookie,
  setExtendedSurveyCookie,
} from "@/lib/discovery-survey-cookie";
import { hasUsefulnessSurveyCookie } from "@/lib/usefulness-survey-cookie";
import { wasUsefulnessCompletedThisSession } from "@/lib/survey-session";
import { trackEvent } from "@/lib/analytics";
import { useSurveyEligibility } from "@/lib/survey-eligibility";
import type { SurveyCampaign } from "@/lib/survey-campaigns";
import { getSurveyTrackingProperties } from "@/lib/survey-campaigns";
import {
  setSurveyCampaignCompleted,
  setSurveyCampaignDismissalCooldown,
} from "@/lib/survey-participation";

type SurveyStep = "source" | "extended-prompt" | "extended-form";
type WouldRecommend = "yes" | "maybe" | "no" | "";

interface DiscoverySurveyState {
  visible: boolean;
  step: SurveyStep;
  isSubmitting: boolean;
  selectedSource: DiscoverySource | null;
  otherDetail: string;
  primaryUse: string;
  improvement: string;
  wouldRecommend: WouldRecommend;
  contact: string;
}

type DiscoverySurveyAction =
  | { type: "show" }
  | { type: "hide" }
  | { type: "submitting"; value: boolean }
  | { type: "source"; value: DiscoverySource | null }
  | { type: "other-detail"; value: string }
  | { type: "step"; value: SurveyStep }
  | { type: "primary-use"; value: string }
  | { type: "improvement"; value: string }
  | { type: "would-recommend"; value: WouldRecommend }
  | { type: "contact"; value: string };

const initialDiscoverySurveyState: DiscoverySurveyState = {
  visible: false,
  step: "source",
  isSubmitting: false,
  selectedSource: null,
  otherDetail: "",
  primaryUse: "",
  improvement: "",
  wouldRecommend: "",
  contact: "",
};

function discoverySurveyReducer(
  state: DiscoverySurveyState,
  action: DiscoverySurveyAction
): DiscoverySurveyState {
  if (action.type === "show") return { ...state, visible: true };
  if (action.type === "hide") return { ...state, visible: false };
  if (action.type === "submitting") return { ...state, isSubmitting: action.value };
  if (action.type === "source") return { ...state, selectedSource: action.value };
  if (action.type === "other-detail") return { ...state, otherDetail: action.value };
  if (action.type === "step") return { ...state, step: action.value };
  if (action.type === "primary-use") return { ...state, primaryUse: action.value };
  if (action.type === "improvement") return { ...state, improvement: action.value };
  if (action.type === "would-recommend") return { ...state, wouldRecommend: action.value };
  return { ...state, contact: action.value };
}

function isEligibleForDiscoverySurvey(requireUsefulnessCompletion: boolean): boolean {
  if (!requireUsefulnessCompletion) {
    return !hasDiscoverySurveySuppression();
  }

  return (
    hasUsefulnessSurveyCookie() &&
    !wasUsefulnessCompletedThisSession() &&
    !hasDiscoverySurveySuppression()
  );
}

export function DiscoverySurvey({
  campaign,
  requireUsefulnessCompletion,
  onFinished,
}: {
  campaign?: SurveyCampaign;
  requireUsefulnessCompletion?: boolean;
  onFinished?: () => void;
}) {
  const surveyRef = useRef<HTMLDialogElement>(null);
  const [state, dispatch] = useReducer(
    discoverySurveyReducer,
    initialDiscoverySurveyState
  );
  const {
    visible,
    step,
    isSubmitting,
    otherDetail,
    primaryUse,
    improvement,
    wouldRecommend,
    contact,
  } = state;
  const surveyEligibility = useSurveyEligibility();
  const shouldRequireUsefulnessCompletion = requireUsefulnessCompletion ?? true;
  const trackingProperties = useMemo(
    () => ({
      ...(campaign ? getSurveyTrackingProperties(campaign) : { survey: "discovery" }),
      ...surveyEligibility.trackingProperties,
    }),
    [campaign, surveyEligibility.trackingProperties]
  );

  useEffect(() => {
    if (
      !surveyEligibility.eligible ||
      visible ||
      !isEligibleForDiscoverySurvey(shouldRequireUsefulnessCompletion)
    ) {
      return;
    }

    trackEvent("survey_shown", trackingProperties);
    // react-doctor-disable-next-line react-doctor/no-chain-state-updates -- Visibility changes after eligibility is confirmed and the impression is tracked once.
    dispatch({ type: "show" });
  }, [shouldRequireUsefulnessCompletion, surveyEligibility, trackingProperties, visible]);

  const closeSurvey = () => {
    dispatch({ type: "hide" });
  };

  const dismiss = () => {
    setDiscoverySurveyDismissalCooldown();
    if (campaign) {
      setSurveyCampaignDismissalCooldown(campaign.id, campaign.cooldownDays);
    }
    trackEvent("survey_dismissed", trackingProperties);
    closeSurvey();
    onFinished?.();
  };

  const submitSource = async (source: DiscoverySource) => {
    if (isSubmitting) {
      return;
    }

    if (source === "other" && !otherDetail.trim()) {
      dispatch({ type: "source", value: "other" });
      return;
    }

    dispatch({ type: "source", value: source });
    dispatch({ type: "submitting", value: true });

    try {
      await fetch("/api/survey/discovery", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          source,
          otherDetail: source === "other" ? otherDetail.trim() : undefined,
        }),
      });
    } catch {
      // Still advance so users are not blocked by network errors.
    } finally {
      setDiscoverySurveyCookie(`source-${source}`);
      if (campaign) {
        setSurveyCampaignCompleted(campaign.id, `source-${source}`);
      }
      trackEvent(
        "survey_completed",
        {
          ...trackingProperties,
          survey: "discovery_source",
          source,
          has_other_detail: source === "other" && otherDetail.trim().length > 0,
        },
        { createPersonProfile: true }
      );
      dispatch({ type: "submitting", value: false });
      if (hasExtendedSurveyCookie()) {
        closeSurvey();
        onFinished?.();
      } else {
        trackEvent("survey_shown", {
          ...trackingProperties,
          survey: "discovery_extended",
        });
        dispatch({ type: "step", value: "extended-prompt" });
      }
    }
  };

  const skipExtendedSurvey = () => {
    setExtendedSurveyCookie("dismissed");
    trackEvent("survey_dismissed", {
      ...trackingProperties,
      survey: "discovery_extended",
    });
    closeSurvey();
    onFinished?.();
  };

  const submitExtendedSurvey = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (isSubmitting || !primaryUse.trim() || !improvement.trim() || !wouldRecommend) {
      return;
    }

    dispatch({ type: "submitting", value: true });

    try {
      await fetch("/api/survey/extended", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          primaryUse: primaryUse.trim(),
          improvement: improvement.trim(),
          wouldRecommend,
          contact: contact.trim() || undefined,
        }),
      });
    } catch {
      // Still close so users are not blocked by network errors.
    } finally {
      setExtendedSurveyCookie("completed");
      trackEvent(
        "survey_completed",
        {
          ...trackingProperties,
          survey: "discovery_extended",
          would_recommend: wouldRecommend,
          has_contact: contact.trim().length > 0,
        },
        { createPersonProfile: true }
      );
      dispatch({ type: "submitting", value: false });
      closeSurvey();
      onFinished?.();
    }
  };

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
  }, [visible, step]);

  if (!visible) {
    return null;
  }

  return (
    <dialog
      open
      ref={surveyRef}
      aria-labelledby="discovery-survey-title"
      aria-describedby="discovery-survey-description"
      className={cn(
        "fixed bottom-[var(--mobile-overlay-gutter)] left-1/2 z-40 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 xl:bottom-4",
        "rounded-lg border border-border bg-background/95 p-4 shadow-lg backdrop-blur-sm",
        "animate-in fade-in-0 slide-in-from-bottom-4 duration-300",
      )}
    >
      <DiscoverySurveyContent
        state={state}
        onDismiss={dismiss}
        onSourceSelect={(source) => {
          if (source === "other") {
            dispatch({ type: "source", value: "other" });
            return;
          }
          void submitSource(source);
        }}
        onOtherDetailChange={(value) => dispatch({ type: "other-detail", value })}
        onOtherSubmit={() => void submitSource("other")}
        onStartExtended={() => dispatch({ type: "step", value: "extended-form" })}
        onSkipExtended={skipExtendedSurvey}
        onExtendedSubmit={submitExtendedSurvey}
        onPrimaryUseChange={(value) => dispatch({ type: "primary-use", value })}
        onImprovementChange={(value) => dispatch({ type: "improvement", value })}
        onWouldRecommendChange={(value) => dispatch({ type: "would-recommend", value })}
        onContactChange={(value) => dispatch({ type: "contact", value })}
      />
    </dialog>
  );
}

interface DiscoverySurveyContentProps {
  state: DiscoverySurveyState;
  onDismiss: () => void;
  onSourceSelect: (source: DiscoverySource) => void;
  onOtherDetailChange: (value: string) => void;
  onOtherSubmit: () => void;
  onStartExtended: () => void;
  onSkipExtended: () => void;
  onExtendedSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onPrimaryUseChange: (value: string) => void;
  onImprovementChange: (value: string) => void;
  onWouldRecommendChange: (value: WouldRecommend) => void;
  onContactChange: (value: string) => void;
}

function DiscoverySurveyContent({
  state,
  onDismiss,
  onSourceSelect,
  onOtherDetailChange,
  onOtherSubmit,
  onStartExtended,
  onSkipExtended,
  onExtendedSubmit,
  onPrimaryUseChange,
  onImprovementChange,
  onWouldRecommendChange,
  onContactChange,
}: DiscoverySurveyContentProps) {
  if (state.step === "source") {
    return (
      <DiscoverySourceStep
        state={state}
        onDismiss={onDismiss}
        onSourceSelect={onSourceSelect}
        onOtherDetailChange={onOtherDetailChange}
        onOtherSubmit={onOtherSubmit}
      />
    );
  }

  if (state.step === "extended-prompt") {
    return (
      <DiscoveryExtendedPrompt
        isSubmitting={state.isSubmitting}
        onStartExtended={onStartExtended}
        onSkipExtended={onSkipExtended}
      />
    );
  }

  return (
    <DiscoveryExtendedForm
      state={state}
      onSubmit={onExtendedSubmit}
      onSkip={onSkipExtended}
      onPrimaryUseChange={onPrimaryUseChange}
      onImprovementChange={onImprovementChange}
      onWouldRecommendChange={onWouldRecommendChange}
      onContactChange={onContactChange}
    />
  );
}

function DiscoverySourceStep({
  state,
  onDismiss,
  onSourceSelect,
  onOtherDetailChange,
  onOtherSubmit,
}: Pick<DiscoverySurveyContentProps, "onDismiss" | "onSourceSelect" | "onOtherDetailChange" | "onOtherSubmit"> & {
  state: DiscoverySurveyState;
}) {
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p id="discovery-survey-title" className="text-sm font-medium text-foreground">
            Quick question
          </p>
          <p id="discovery-survey-description" className="text-sm text-muted-foreground text-pretty">
            How did you find this website?
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0 text-muted-foreground"
          onClick={onDismiss}
          disabled={state.isSubmitting}
          aria-label="Dismiss survey"
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2">
        {DISCOVERY_SOURCES.map((source) => (
          <Button
            key={source}
            type="button"
            variant={state.selectedSource === source ? "default" : "outline"}
            size="sm"
            className="justify-center"
            onClick={() => onSourceSelect(source)}
            disabled={state.isSubmitting}
          >
            {DISCOVERY_SOURCE_LABELS[source]}
          </Button>
        ))}
      </div>

      {state.selectedSource === "other" ? (
        <div className="mt-3 space-y-2">
          <Input
            value={state.otherDetail}
            onChange={(event) => onOtherDetailChange(event.target.value)}
            placeholder="Tell us how you found us..."
            disabled={state.isSubmitting}
            aria-label="How you found the site"
          />
          <Button
            type="button"
            size="sm"
            className="w-full"
            onClick={onOtherSubmit}
            disabled={state.isSubmitting || !state.otherDetail.trim()}
          >
            Submit
          </Button>
        </div>
      ) : null}
    </>
  );
}

function DiscoveryExtendedPrompt({
  isSubmitting,
  onStartExtended,
  onSkipExtended,
}: {
  isSubmitting: boolean;
  onStartExtended: () => void;
  onSkipExtended: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <p id="discovery-survey-title" className="text-sm font-medium text-foreground">
          Thanks for sharing!
        </p>
        <p id="discovery-survey-description" className="text-sm text-muted-foreground text-pretty">
          Got 30 seconds for a few more questions? It helps us improve the site.
        </p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" className="flex-1" onClick={onStartExtended} disabled={isSubmitting}>
          Sure, I&apos;ll help
        </Button>
        <Button type="button" variant="outline" className="flex-1" onClick={onSkipExtended} disabled={isSubmitting}>
          No thanks
        </Button>
      </div>
    </div>
  );
}

function DiscoveryExtendedForm({
  state,
  onSubmit,
  onSkip,
  onPrimaryUseChange,
  onImprovementChange,
  onWouldRecommendChange,
  onContactChange,
}: Pick<
  DiscoverySurveyContentProps,
  | "onPrimaryUseChange"
  | "onImprovementChange"
  | "onWouldRecommendChange"
  | "onContactChange"
> & {
  state: DiscoverySurveyState;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  onSkip: () => void;
}) {
  const submitDisabled =
    state.isSubmitting ||
    !state.primaryUse.trim() ||
    !state.improvement.trim() ||
    !state.wouldRecommend;

  return (
    <form className="space-y-3" onSubmit={onSubmit} aria-busy={state.isSubmitting}>
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">A few quick questions</p>
        <p className="text-xs text-muted-foreground">This should take about 30 seconds.</p>
      </div>

      <div className="space-y-2">
        <label htmlFor="extended-primary-use" className="text-sm font-medium">
          What do you mainly use the site for?
        </label>
        <Input
          id="extended-primary-use"
          value={state.primaryUse}
          onChange={(event) => onPrimaryUseChange(event.target.value)}
          placeholder="Checking prices, browsing listings..."
          disabled={state.isSubmitting}
          required
        />
      </div>

      <div className="space-y-2">
        <label htmlFor="extended-improvement" className="text-sm font-medium">
          What&apos;s one thing we could improve?
        </label>
        <Textarea
          id="extended-improvement"
          value={state.improvement}
          onChange={(event) => onImprovementChange(event.target.value)}
          placeholder="Share one idea..."
          disabled={state.isSubmitting}
          required
          rows={3}
        />
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Would you recommend this site to other players?</p>
        <div className="flex gap-2">
          {(["yes", "maybe", "no"] as const).map((option) => (
            <Button
              key={option}
              type="button"
              variant={state.wouldRecommend === option ? "default" : "outline"}
              size="sm"
              className="flex-1 capitalize"
              onClick={() => onWouldRecommendChange(option)}
              disabled={state.isSubmitting}
            >
              {option}
            </Button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor="extended-contact" className="text-sm font-medium">
          How can we reach you? <span className="font-normal text-muted-foreground">(optional)</span>
        </label>
        <Input
          id="extended-contact"
          value={state.contact}
          onChange={(event) => onContactChange(event.target.value)}
          placeholder="Email, Discord username..."
          disabled={state.isSubmitting}
          maxLength={200}
        />
      </div>

      <div className="flex gap-2 pt-1">
        <Button type="button" variant="ghost" size="sm" onClick={onSkip} disabled={state.isSubmitting}>
          Skip
        </Button>
        <Button type="submit" size="sm" className="flex-1" disabled={submitDisabled}>
          {state.isSubmitting ? "Sending..." : "Submit"}
        </Button>
      </div>
    </form>
  );
}
