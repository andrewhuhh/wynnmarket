import { NextResponse } from "next/server";

const PLAYER_API_BASE = "https://api.wynncraft.com/v3/player";

type CharacterData = {
  type?: string;
  level?: number;
  nickname?: string | null;
};

type PlayerPayload = {
  username?: string;
  activeCharacter?: string | null;
  characters?: Record<string, CharacterData>;
  error?: string;
};

function pickCharacter(payload: PlayerPayload): { id: string; data: CharacterData } | null {
  const characters = payload.characters;
  if (!characters || typeof characters !== "object") return null;

  const activeId = payload.activeCharacter;
  if (activeId && characters[activeId]) {
    return { id: activeId, data: characters[activeId] };
  }

  const entries = Object.entries(characters)
    .flatMap(([id, data]) => {
      const level = typeof data.level === "number" ? data.level : -1;
      return level >= 0 ? [{ id, data, level }] : [];
    })
    .sort((a, b) => b.level - a.level);

  if (entries.length === 0) return null;
  return { id: entries[0].id, data: entries[0].data };
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> }
) {
  const { name } = await params;
  const decodedName = decodeURIComponent(name ?? "").trim();

  if (!decodedName) {
    return NextResponse.json({ error: "Missing player name." }, { status: 400 });
  }

  try {
    const response = await fetch(
      `${PLAYER_API_BASE}/${encodeURIComponent(decodedName)}?fullResult`,
      { next: { revalidate: 120 } }
    );

    if (!response.ok) {
      return NextResponse.json(
        { error: "Unable to load player data." },
        { status: response.status }
      );
    }

    const payload = (await response.json()) as PlayerPayload;

    if (!payload || typeof payload !== "object") {
      return NextResponse.json(
        { error: "Unexpected response from Wynncraft API." },
        { status: 502 }
      );
    }

    if (payload.error) {
      return NextResponse.json({ error: payload.error }, { status: 404 });
    }

    const selected = pickCharacter(payload);
    if (!selected) {
      return NextResponse.json(
        { error: "Player character data unavailable." },
        { status: 404 }
      );
    }

    const classType =
      typeof selected.data.type === "string" ? selected.data.type.toLowerCase() : null;
    const level = typeof selected.data.level === "number" ? selected.data.level : null;

    if (!classType || level === null) {
      return NextResponse.json(
        { error: "Player class or level missing." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        username: payload.username ?? decodedName,
        characterId: selected.id,
        characterName: selected.data.nickname ?? null,
        classType,
        level,
      },
      {
        headers: {
          "Cache-Control": "public, max-age=120, stale-while-revalidate=300",
        },
      }
    );
  } catch (error) {
    console.error("Failed to fetch Wynncraft player data:", error);
    return NextResponse.json(
      { error: "Failed to fetch player data." },
      { status: 502 }
    );
  }
}
