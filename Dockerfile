FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY NEXT_PUBLIC_SIGN_IN_ENABLED \
    NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED NEXT_PUBLIC_PLATFORM_OLD_ACCOUNT_SCOPES
ENV NEXT_TELEMETRY_DISABLED=1
# Compile only: prerendering would need the database during the build.
RUN npx next build --experimental-build-mode compile && mkdir -p .next/cache

FROM node:24-slim AS web
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
ARG NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL \
    NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY
COPY --from=build --chown=node /app/.next/standalone ./
COPY --from=build --chown=node /app/.next/static ./.next/static
COPY --from=build --chown=node /app/.next/cache ./.next/cache
COPY --from=build /app/public ./public
USER node
CMD ["node", "server.js"]

FROM denoland/deno:2.6.0 AS jobs
WORKDIR /app
COPY --chown=deno supabase/functions ./
USER deno
RUN deno cache --no-lock runner.ts sync-prices/index.ts refresh-avg30d/index.ts
CMD ["run", "--no-lock", "--cached-only", "--allow-env", "--allow-net", "--allow-run", "--allow-read", "runner.ts"]
