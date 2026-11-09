/* eslint-disable @next/next/no-img-element */
import { ImageResponse } from "next/og";
import { readFileSync } from "fs";
import { join } from "path";
import { fetchTradeListingServer } from "@/lib/trade-board-server";
import { formatPrice } from "@/lib/utils";
import { buildWynnTooltipModel, MC_COLORS, type WynnTooltipLine } from "@/lib/wynn-tooltip-data";

const RARITY_COLORS: Record<string, string> = {
  Common: "#6b7280",
  Unique: "#b5a642",
  Rare: "#c94caa",
  Legendary: "#3aa8a8",
  Fabled: "#c75a3a",
  Mythic: "#8b3db5",
  Set: "#46a65e",
};

const MAX_ID_LINES = 6;

function getOgRarityColor(rarity: string | null): string {
  if (!rarity) return "#334155";
  const normalized =
    rarity.toLowerCase() === "normal"
      ? "Common"
      : rarity.charAt(0).toUpperCase() + rarity.slice(1).toLowerCase();
  return RARITY_COLORS[normalized] ?? "#334155";
}

function resolveIconUrl(iconUrl: string | null): string | null {
  if (!iconUrl) return null;
  if (/^https?:\/\//i.test(iconUrl)) return iconUrl;
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;
  if (!siteUrl) return null;
  return `${siteUrl.replace(/\/$/, "")}${iconUrl}`;
}

export async function renderTradeListingImage(
  id: string,
  size: { width: number; height: number }
) {
  const fontData = readFileSync(join(process.cwd(), "public/fonts/Minecraftia.ttf"));
  const detail = await fetchTradeListingServer(id);

  const baseOptions = {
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
  };

  if (!detail) {
    return new ImageResponse(
      (
        <div
          style={{
            backgroundColor: "#0b0f14",
            color: "#94a3b8",
            height: "100%",
            width: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontFamily: "Minecraftia",
            fontSize: 40,
          }}
        >
          wynnventory Trade Board
        </div>
      ),
      baseOptions
    );
  }

  const { listing, officialData } = detail;
  const rarityColor = getOgRarityColor(listing.rarity);
  const iconUrl = resolveIconUrl(listing.icon_url);
  const sideLabel = listing.side === "sell" ? "Sell offer" : "Buy request";
  const priceLabel =
    listing.price_mode === "offers" || listing.price === null
      ? "Open to offers"
      : `${formatPrice(listing.price)}${listing.price_mode === "negotiable" ? " OBO" : ""}`;

  const model = buildWynnTooltipModel({
    officialData,
    displayName: listing.display_name,
    rarity: listing.rarity,
    statRolls: listing.stat_rolls,
    unidentified: listing.unidentified,
    shinyStat: listing.shiny_stat,
    rerollCount: listing.reroll_count,
  });

  const idLines = model.lines
    .filter(
      (line): line is Extract<WynnTooltipLine, { kind: "identification" }> =>
        line.kind === "identification"
    )
    .slice(0, MAX_ID_LINES);

  return new ImageResponse(
    (
      <div
        style={{
          backgroundColor: "#0b0f14",
          backgroundImage: "linear-gradient(135deg, #0b0f14 0%, #111827 45%, #0b0f14 100%)",
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          padding: "48px",
          fontFamily: "Minecraftia",
          position: "relative",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            backgroundColor: "rgba(9, 9, 11, 0.95)",
            border: `4px solid ${rarityColor}`,
            borderRadius: "12px",
            padding: "36px 56px",
            maxWidth: "900px",
          }}
        >
          {iconUrl ? (
            // react-doctor-disable-next-line react-doctor/nextjs-no-img-element -- ImageResponse renders HTML-like elements, not next/image components.
            <img
              src={iconUrl}
              alt=""
              width={72}
              height={72}
              style={{ marginBottom: "16px", imageRendering: "pixelated" }}
            />
          ) : null}
          <div
            style={{
              fontSize: 44,
              color: rarityColor,
              display: "flex",
              textAlign: "center",
              marginBottom: listing.unidentified || idLines.length > 0 ? "12px" : "24px",
            }}
          >
            {listing.shiny_stat ? "✦ " : ""}
            {listing.display_name}
          </div>
          {listing.unidentified ? (
            <div
              style={{
                fontSize: 26,
                color: MC_COLORS.gold,
                display: "flex",
                marginBottom: "20px",
              }}
            >
              Unidentified
            </div>
          ) : null}
          {idLines.length > 0 ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                marginBottom: "24px",
              }}
            >
              {idLines.map((line, index) => (
                <div
                  key={`${line.label}-${index}`}
                  style={{ display: "flex", fontSize: 24, lineHeight: 1.6 }}
                >
                  <span style={{ color: line.muted ? MC_COLORS.darkGray : line.valueColor }}>
                    {line.valueText}
                  </span>
                  <span style={{ color: MC_COLORS.gray, marginLeft: "12px" }}>{line.label}</span>
                  {line.rollText ? (
                    <span
                      style={{ color: line.rollColor ?? MC_COLORS.gray, marginLeft: "12px" }}
                    >
                      {line.rollText}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
          <div style={{ display: "flex", fontSize: 34, color: MC_COLORS.green }}>{priceLabel}</div>
        </div>
        <div
          style={{
            position: "absolute",
            bottom: "36px",
            display: "flex",
            fontSize: 22,
            color: "#94a3b8",
          }}
        >
          wynnventory Trade Board · {sideLabel} by {listing.lister_username}
        </div>
      </div>
    ),
    baseOptions
  );
}
