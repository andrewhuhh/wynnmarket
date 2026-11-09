import type { Metadata } from "next";
import { LootpoolClient } from "@/components/lootpool/lootpool-client";
import { fetchLootpoolData } from "@/lib/pool-data";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Loot Run Pools - Wynncraft Market",
  description:
    "Current loot run pool rotations with mythic price insights so you can quickly compare high-value regions and farm smarter.",
};

export default async function LootpoolsPage() {
  const initialData = await fetchLootpoolData();

  return <LootpoolClient initialData={initialData} />;
}
