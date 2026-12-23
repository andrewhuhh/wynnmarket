export function getSiteUrl(request: { nextUrl: { origin: string } }) {
  return new URL(process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin);
}
