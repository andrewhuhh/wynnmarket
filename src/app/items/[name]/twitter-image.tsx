/* eslint-disable @next/next/no-img-element */
import { ImageResponse } from "next/og";
import { readFileSync } from "fs";
import { join } from "path";
import { getItemByNameTier } from "@/lib/item-cache";
import { formatItemDisplayName, parseItemDisplayName } from "@/lib/utils";
import { formatTitleCase, type OfficialItemData } from "./types";

export const runtime = "nodejs";
// Twitter images are pure derivations of the items row + static assets —
// refresh daily so each social-unfurl bot hit doesn't re-query Supabase.
export const revalidate = 86400;
export const size = {
  width: 1200,
  height: 600,
};
export const contentType = "image/png";
export const alt = "Wynncraft Market Item";

const RARITY_COLORS: Record<string, string> = {
  Common: "#6b7280",
  Unique: "#b5a642",
  Rare: "#c94caa",
  Legendary: "#3aa8a8",
  Fabled: "#c75a3a",
  Mythic: "#8b3db5",
  Set: "#46a65e",
};

export default async function TwitterImage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const fontData = readFileSync(join(process.cwd(), "public/fonts/Minecraftia.ttf"));
  const bgData = readFileSync(join(process.cwd(), "public/og-background.jpg"));
  const bgBase64 = bgData.toString("base64");
  const bgDataUri = `data:image/jpeg;base64,${bgBase64}`;

  let decodedName: string;
  try {
    decodedName = decodeURIComponent(name);
  } catch {
    decodedName = name;
  }
  const { name: itemName, tier } = parseItemDisplayName(decodedName);
  const displayName = formatItemDisplayName(itemName, tier);

  const item = await getItemByNameTier(itemName, tier);
  const officialData = (item?.official_data ?? null) as OfficialItemData | null;

  const descParts: string[] = [];
  if (officialData?.requirements?.level) {
    descParts.push(`Lv. ${officialData.requirements.level}`);
  }
  if (item?.rarity) {
    descParts.push(item.rarity);
  }
  const typeName =
    officialData?.armourType ||
    officialData?.accessoryType ||
    officialData?.weaponType ||
    officialData?.toolType ||
    officialData?.type ||
    null;
  if (typeName) {
    descParts.push(formatTitleCase(typeName));
  }
  const description = descParts.join(" ");

  const rarityColor = item?.rarity && RARITY_COLORS[item.rarity] ? RARITY_COLORS[item.rarity] : "#334155";

  return new ImageResponse(
    (
      <div
        style={{
          backgroundColor: "#0b0f14",
          backgroundImage: "linear-gradient(135deg, #0b0f14 0%, #111827 45%, #0b0f14 100%)",
          color: "#e2e8f0",
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px",
          fontFamily: "Minecraftia",
          position: "relative",
        }}
      >
        {/* react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- ImageResponse renders HTML-like elements, not next/image components. */}
        <img
          src={bgDataUri}
          alt=""
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: 1200,
            height: 600,
            opacity: 0.2,
          }}
        />
        <div style={{ display: "flex", flex: 1, width: "100%", alignItems: "center" }}>
          <div
            style={{
              width: "6px",
              height: "80px",
              backgroundColor: rarityColor,
              marginRight: "40px",
              display: "flex",
            }}
          />
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <div
              style={{
                fontSize: 64,
                letterSpacing: "-0.02em",
                lineHeight: 1.1,
                display: "flex",
                flexWrap: "wrap",
              }}
            >
              {displayName}
            </div>
            {description ? (
              <div
                style={{
                  fontSize: 28,
                  color: "#94a3b8",
                  marginTop: "12px",
                  display: "flex",
                }}
              >
                {description}
              </div>
            ) : null}
          </div>
        </div>
        <div
          style={{
            fontSize: 22,
            color: "#94a3b8",
            display: "flex",
          }}
        >
          wynnmarket.com
        </div>
      </div>
    ),
    {
      width: size.width,
      height: size.height,
      fonts: [
        {
          name: "Minecraftia",
          data: fontData,
          weight: 400 as const,
          style: "normal" as const,
        },
      ],
    }
  );
}
