import type { NextRequest } from "next/server";
import { platformSignInEnabled } from "@/lib/platform-sign-in";
import { readSessionToken } from "@/lib/platform-session";

export function getBearerToken(request: NextRequest): string | null {
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);
  return match?.[1] ?? null;
}

export async function getAuthenticatedUser(request: NextRequest): Promise<{ id: string } | null> {
  const bearerToken = getBearerToken(request);
  return bearerToken && platformSignInEnabled ? readSessionToken(bearerToken) : null;
}
