import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Required for PostHog reverse proxy: trailing-slash API requests must not redirect.
  skipTrailingSlashRedirect: true,
  async rewrites() {
    return [
      {
        source: "/ingest/static/:path*",
        destination: "https://us-assets.i.posthog.com/static/:path*",
      },
      {
        source: "/ingest/:path*",
        destination: "https://us.i.posthog.com/:path*",
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.wynncraft.com",
        pathname: "/nextgen/itemguide/**",
      },
      {
        protocol: "https",
        hostname: "mc-heads.net",
        pathname: "/avatar/**",
      },
    ],
  },
};

export default nextConfig;
