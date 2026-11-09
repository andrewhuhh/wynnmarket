"use client";

import { useEffect, useState } from "react";
import { DiscoverySurvey } from "@/components/layout/discovery-survey";
import { FeatureInterestSurvey } from "@/components/layout/feature-interest-survey";
import { UsefulnessSurvey } from "@/components/layout/usefulness-survey";
import { SURVEY_CAMPAIGNS, type SurveyCampaign } from "@/lib/survey-campaigns";
import { hasDiscoverySurveySuppression } from "@/lib/discovery-survey-cookie";
import {
  hasUsefulnessSurveyCookie,
  hasUsefulnessSurveySuppression,
} from "@/lib/usefulness-survey-cookie";
import { hasSurveyCampaignSuppression } from "@/lib/survey-participation";
import { useSurveyEligibility } from "@/lib/survey-eligibility";
import { wasUsefulnessCompletedThisSession } from "@/lib/survey-session";

function isUsefulnessCampaignEnabled(): boolean {
  return Boolean(
    SURVEY_CAMPAIGNS.find(
      (campaign) => campaign.id === "usefulness-v1" && campaign.enabled
    )
  );
}

function matchesAudience(
  campaign: SurveyCampaign,
  surveyEligibility: ReturnType<typeof useSurveyEligibility>
): boolean {
  if (!surveyEligibility.eligible) {
    return false;
  }

  const { page_type, trigger_reason } = surveyEligibility.trackingProperties;

  if (
    campaign.audience?.pageTypes &&
    !campaign.audience.pageTypes.includes(String(page_type))
  ) {
    return false;
  }

  if (
    campaign.audience?.triggerReasons &&
    !campaign.audience.triggerReasons.includes(String(trigger_reason))
  ) {
    return false;
  }

  return true;
}

function isLegacyCampaignSuppressed(campaign: SurveyCampaign): boolean {
  if (campaign.id === "usefulness-v1") {
    return hasUsefulnessSurveySuppression();
  }

  if (campaign.id === "user-info-discovery-v1") {
    return hasDiscoverySurveySuppression();
  }

  return false;
}

function isCampaignEligible(
  campaign: SurveyCampaign,
  surveyEligibility: ReturnType<typeof useSurveyEligibility>
): boolean {
  if (!campaign.enabled || !matchesAudience(campaign, surveyEligibility)) {
    return false;
  }

  if (hasSurveyCampaignSuppression(campaign.id) || isLegacyCampaignSuppressed(campaign)) {
    return false;
  }

  if (campaign.id === "user-info-discovery-v1" && isUsefulnessCampaignEnabled()) {
    return hasUsefulnessSurveyCookie() && !wasUsefulnessCompletedThisSession();
  }

  return true;
}

export function SurveyHost() {
  const [mounted, setMounted] = useState(false);
  const surveyEligibility = useSurveyEligibility();
  const [, setRevision] = useState(0);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setMounted(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const activeCampaign =
    [...SURVEY_CAMPAIGNS]
      .sort((left, right) => left.priority - right.priority)
      .find((campaign) => isCampaignEligible(campaign, surveyEligibility)) ?? null;

  const refreshCampaigns = () => setRevision((current) => current + 1);

  if (!mounted || !activeCampaign) {
    return null;
  }

  if (activeCampaign.renderer === "usefulness") {
    return (
      <UsefulnessSurvey
        campaign={activeCampaign}
        onFinished={refreshCampaigns}
      />
    );
  }

  if (activeCampaign.renderer === "discovery") {
    return (
      <DiscoverySurvey
        campaign={activeCampaign}
        requireUsefulnessCompletion={isUsefulnessCampaignEnabled()}
        onFinished={refreshCampaigns}
      />
    );
  }

  return (
    <FeatureInterestSurvey
      campaign={activeCampaign}
      surveyEligibility={surveyEligibility}
      onFinished={refreshCampaigns}
    />
  );
}
