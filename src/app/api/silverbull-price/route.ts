import { NextResponse } from "next/server";

export const runtime = "nodejs";

const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024; // Keep in sync with client (8 MB)
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "image/gif",
]);
const MAX_PLAYER_NAME_LENGTH = 32;

const EXTENSION_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

function sanitizeFilename(name: string, fallbackExt: string): string {
  const base = name
    .split(/[\\/]/)
    .pop()
    ?.replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 80) ?? "";
  if (base && /\.[a-z0-9]+$/i.test(base)) {
    return base;
  }
  const fallback = `silverbull-${Date.now()}.${fallbackExt}`;
  return base ? `${base}.${fallbackExt}` : fallback;
}

function sanitizePlayerName(value: string): string {
  // Strip control chars, collapse whitespace, cap length
  return value
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_PLAYER_NAME_LENGTH);
}

export async function POST(request: Request) {
  const webhookUrl = process.env.DISCORD_SILVERBULL_WEBHOOK_URL;

  if (!webhookUrl) {
    return NextResponse.json(
      { error: "Silverbull submission system not configured" },
      { status: 503 }
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const fileEntry = form.get("screenshot");
  if (!(fileEntry instanceof File)) {
    return NextResponse.json(
      { error: "Screenshot file is required." },
      { status: 400 }
    );
  }

  if (fileEntry.size === 0) {
    return NextResponse.json({ error: "Screenshot file is empty." }, { status: 400 });
  }

  if (fileEntry.size > MAX_FILE_SIZE_BYTES) {
    return NextResponse.json(
      {
        error: `Image is too large. Max size is ${Math.round(
          MAX_FILE_SIZE_BYTES / 1024 / 1024
        )} MB.`,
      },
      { status: 413 }
    );
  }

  if (!ALLOWED_MIME_TYPES.has(fileEntry.type)) {
    return NextResponse.json(
      { error: "Unsupported image type. Use PNG, JPEG, WEBP, or GIF." },
      { status: 415 }
    );
  }

  const playerNameRaw = form.get("playerName");
  const playerName =
    typeof playerNameRaw === "string" ? sanitizePlayerName(playerNameRaw) : "";

  const ext = EXTENSION_BY_MIME[fileEntry.type] ?? "png";
  const filename = sanitizeFilename(fileEntry.name || `silverbull.${ext}`, ext);

  const description = playerName
    ? `Submitted by **${playerName.replace(/[*_`~|]/g, (m) => `\\${m}`)}**`
    : "Submitted anonymously";

  const webhookPayload = {
    content: null,
    embeds: [
      {
        title: "Silverbull Share Price Screenshot",
        description,
        color: 0x9b59b6,
        image: {
          url: `attachment://${filename}`,
        },
        timestamp: new Date().toISOString(),
        footer: {
          text: "Silverbull price submission",
        },
      },
    ],
    attachments: [
      {
        id: 0,
        filename,
        description: playerName
          ? `Silverbull share screenshot from ${playerName}`
          : "Anonymous Silverbull share screenshot",
      },
    ],
  };

  const outgoing = new FormData();
  outgoing.append("payload_json", JSON.stringify(webhookPayload));
  outgoing.append("files[0]", fileEntry, filename);

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      body: outgoing,
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      console.error(
        "Discord webhook (silverbull) request failed",
        response.status,
        errorBody
      );
      return NextResponse.json(
        { error: "Failed to forward screenshot to Discord." },
        { status: 502 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Discord webhook (silverbull) request failed", error);
    return NextResponse.json(
      { error: "Failed to forward screenshot to Discord." },
      { status: 502 }
    );
  }
}
