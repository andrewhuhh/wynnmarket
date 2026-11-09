/* eslint-disable @next/next/no-img-element */
import { ImageResponse } from "next/og";
import { readFileSync } from "fs";
import { join } from "path";

export const runtime = "nodejs";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const fontData = readFileSync(join(process.cwd(), "public/fonts/Minecraftia.ttf"));
  const bgData = readFileSync(join(process.cwd(), "public/og-background.jpg"));
  const bgBase64 = bgData.toString("base64");
  const bgDataUri = `data:image/jpeg;base64,${bgBase64}`;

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
          justifyContent: "center",
          alignItems: "center",
          padding: "64px",
          gap: "24px",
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
            height: 630,
            opacity: 0.2,
          }}
        />
        <div
          style={{
            fontSize: 72,
            letterSpacing: "-0.02em",
            textAlign: "center",
          }}
        >
          WynnMarket
        </div>
        <div
          style={{
            fontSize: 24,
            color: "#94a3b8",
            textAlign: "center",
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
