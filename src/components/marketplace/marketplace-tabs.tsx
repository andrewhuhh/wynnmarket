"use client";

import { UnderlineTabs } from "@/components/shared/underline-tabs";

export type TabType = "popular" | "newly-listed" | "saved";

interface MarketplaceTabsProps {
  activeTab: TabType;
  onTabChange: (tab: TabType) => void;
}

const MARKETPLACE_TABS: { id: TabType; label: string; shortLabel: string }[] = [
  { id: "popular", label: "Popular Items", shortLabel: "Popular" },
  { id: "saved", label: "Saved Items", shortLabel: "Saved" },
  { id: "newly-listed", label: "Newly Listed", shortLabel: "New" },
];

export function MarketplaceTabs({ activeTab, onTabChange }: MarketplaceTabsProps) {
  return (
    <UnderlineTabs
      tabs={MARKETPLACE_TABS}
      activeTab={activeTab}
      onTabChange={(tabId) => onTabChange(tabId as TabType)}
    />
  );
}
