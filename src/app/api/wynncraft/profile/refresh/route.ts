import { NextRequest, NextResponse } from "next/server";
import { platformSignInEnabled } from "@/lib/platform-sign-in";
import { getAuthenticatedUser, getBearerToken } from "@/lib/request-user";
import { createSupabaseAdminClient } from "@/lib/supabase-admin";
import { fetchWynncraftProfileDetails, fetchWynncraftProfileSnapshot } from "@/lib/wynncraft-profile";

export async function POST(request: NextRequest) {
  if (!getBearerToken(request)) {
    return NextResponse.json({ error: "Sign in before refreshing Wynncraft." }, { status: 401 });
  }

  const user = await getAuthenticatedUser(request);

  if (!user) {
    return NextResponse.json(
      { error: platformSignInEnabled ? "Your sign-in has ended. Sign in again." : "Invalid Supabase session." },
      { status: 401 }
    );
  }

  const supabase = createSupabaseAdminClient();
  const { data: connection, error: connectionError } = await supabase
    .from("wynncraft_connections")
    .select("wynncraft_uuid")
    .eq("user_id", user.id)
    .maybeSingle();

  if (connectionError) {
    console.error("Failed to load Wynncraft connection for refresh:", connectionError);
    return NextResponse.json({ error: "Could not load Wynncraft connection." }, { status: 500 });
  }

  if (!connection?.wynncraft_uuid) {
    return NextResponse.json({ error: "No Wynncraft account is linked." }, { status: 404 });
  }

  try {
    const fetchProfile = platformSignInEnabled ? fetchWynncraftProfileDetails : fetchWynncraftProfileSnapshot;
    const snapshot = await fetchProfile(connection.wynncraft_uuid);
    const { data, error } = await supabase
      .from("wynncraft_connections")
      .update(snapshot)
      .eq("user_id", user.id)
      .select(
        "user_id,wynncraft_uuid,username,rank,support_rank,shortened_rank,rank_badge,avatar_url,player_head_url,online,server,first_join,last_join,guild_name,guild_prefix,active_character_uuid,active_character_type,active_character_level,active_character_total_level,active_character_playtime,total_level,content_completion,completed_quests,dungeons_total,raids_total,caves_total,lootruns_total,mobs_killed,chests_found,scopes,connected_at,updated_at,profile_synced_at,raw_characters"
      )
      .single();

    if (error) {
      throw error;
    }

    return NextResponse.json({ connection: data });
  } catch (error) {
    console.error("Failed to refresh Wynncraft profile:", error);
    return NextResponse.json({ error: "Could not refresh Wynncraft profile." }, { status: 500 });
  }
}
