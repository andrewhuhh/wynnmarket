import type { SupabaseClient } from "@supabase/supabase-js";

export type ApiRateLimitResult = {
  allowed: boolean;
  currentCount: number;
  retryAfterSeconds: number;
  resetAt: string;
};

type RateLimitRow = {
  allowed: boolean;
  current_count: number;
  retry_after_seconds: number;
  reset_at: string;
};

export async function checkApiRateLimit(
  supabase: SupabaseClient,
  bucketKey: string,
  maxRequests: number,
  windowSeconds: number
): Promise<ApiRateLimitResult> {
  const { data, error } = await supabase
    .rpc("check_api_rate_limit", {
      bucket_key: bucketKey,
      max_requests: maxRequests,
      window_seconds: windowSeconds,
    })
    .single<RateLimitRow>();

  if (error) {
    throw error;
  }

  return {
    allowed: data.allowed,
    currentCount: data.current_count,
    retryAfterSeconds: data.retry_after_seconds,
    resetAt: data.reset_at,
  };
}

export function getClientIp(request: Request) {
  const cloudflareIp = request.headers.get("cf-connecting-ip");
  if (cloudflareIp) {
    return cloudflareIp;
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  return forwardedFor?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

export function rateLimitHeaders(result: ApiRateLimitResult, maxRequests: number) {
  return {
    "X-RateLimit-Limit": String(maxRequests),
    "X-RateLimit-Remaining": String(
      Math.max(0, maxRequests - result.currentCount)
    ),
    "X-RateLimit-Reset": result.resetAt,
  };
}
