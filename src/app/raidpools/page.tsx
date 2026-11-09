import type { Metadata } from "next";
import { RaidpoolClient } from "@/components/raidpool/raidpool-client";
import { fetchRaidpoolData } from "@/lib/pool-data";

export const revalidate = 600;

export const metadata: Metadata = {
  title: "Raid Pools - Wynncraft Market",
  description:
    "Current raid pool rotations with mythic price insights and active gambits.",
};

export default async function RaidpoolsPage() {
  const initialData = await fetchRaidpoolData();

  return <RaidpoolClient initialData={initialData} />;
}
