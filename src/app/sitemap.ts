import type { MetadataRoute } from "next";
import { formatItemDisplayName } from "@/lib/utils";
import { supabase } from "@/lib/supabase";

export const revalidate = 3600;

const BATCH_SIZE = 1000;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const allItems: Array<{
    name: string;
    tier: number | null;
    last_listed_at: string | null;
    first_seen: string;
  }> = [];
  let offset = 0;

  while (true) {
    const { data, error } = await supabase
      .from("items")
      .select("name, tier, last_listed_at, first_seen")
      .order("id", { ascending: true })
      .range(offset, offset + BATCH_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;
    allItems.push(...data);
    if (data.length < BATCH_SIZE) break;
    offset += BATCH_SIZE;
  }

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: baseUrl, lastModified: new Date(), changeFrequency: "hourly", priority: 1.0 },
    {
      url: `${baseUrl}/wynnbuilder`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.5,
    },
    {
      url: `${baseUrl}/wynnbuilder/builds`,
      lastModified: new Date(),
      changeFrequency: "monthly",
      priority: 0.4,
    },
  ];

  const itemRoutes: MetadataRoute.Sitemap = allItems.map((item) => {
    const displayName = formatItemDisplayName(item.name, item.tier ?? null);
    return {
      url: `${baseUrl}/items/${encodeURIComponent(displayName)}`,
      lastModified: item.last_listed_at ? new Date(item.last_listed_at) : new Date(item.first_seen),
      changeFrequency: "daily",
      priority: 0.7,
    };
  });

  return [...staticRoutes, ...itemRoutes];
}
