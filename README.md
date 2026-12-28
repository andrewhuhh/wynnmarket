# Wynncraft Market

A modern web interface for browsing Wynncraft trade market listings with price history tracking. USD values are calculated based on the price of silverbull share in the market.

## Data Limitations

Wynnventory currently does not provide sell data for items, nor can we get this information from Wynncraft's official API. There's no official or verifiable source that publishes item sell data. All we have to use for estimating and presenting prices is listing data collected by users on behalf of Wynnventory via the in-game trade market mod.

## Tech Stack

- **Framework**: Next.js 16.1.4 (App Router)
- **Runtime**: React 19.2.3
- **Database**: Supabase Postgres with @supabase/supabase-js v2.91.1
- **Styling**: 
  - Tailwind CSS v4 with PostCSS
  - shadcn/ui components (Radix UI based)
  - class-variance-authority for component variants
  - clsx and tailwind-merge for conditional styling
- **Charts**: Recharts v2.15.4
- **UI Components**:
  - Radix UI primitives (checkbox, collapsible, dialog, label, popover, select, slider, slot, switch, tooltip)
  - Lucide React v0.563.0 for icons
  - Sonner v2.0.7 for toast notifications
  - Vaul v1.1.2 for drawer/modal components
- **Theme**: next-themes v0.4.6 for dark mode support
- **Development**: TypeScript 5, ESLint 9

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Set Up Supabase

1. Create a Supabase project at [supabase.com](https://supabase.com)
2. Set up your database schema (items and price_snapshots tables with RLS policies)
3. Copy your project URL and anon key to `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://xxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=xxxxx
WYNNVENTORY_API_KEY=your_api_key

# Optional Discord webhooks
DISCORD_FEEDBACK_WEBHOOK_URL=https://discord.com/api/webhooks/...
DISCORD_SURVEY_RESPONSE_WEBHOOK_URL=https://discord.com/api/webhooks/...
DISCORD_MESSAGES_WEBHOOK_URL=https://discord.com/api/webhooks/...
# Silverbull share-price screenshots posted via the in-app tool are forwarded here.
DISCORD_SILVERBULL_WEBHOOK_URL=https://discord.com/api/webhooks/...
# Manual agent-use only. Never post automatically.
DISCORD_UPDATES_CHANNEL_WEBHOOK_URL=https://discord.com/api/webhooks/...

# Discord slash command for Silverbull share price updates
DISCORD_APPLICATION_ID=your_discord_application_id
DISCORD_PUBLIC_KEY=your_discord_public_key
DISCORD_BOT_TOKEN=your_discord_bot_token
DISCORD_GUILD_ID=your_discord_server_id
SILVERBULL_ADMIN_DISCORD_IDS=your_discord_user_id
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

# Wynncraft account linking
WYNNCRAFT_CLIENT_ID=your_wynncraft_application_id
WYNNCRAFT_CLIENT_SECRET=your_wynncraft_application_secret
WYNNCRAFT_OAUTH_APPLICATION_TYPE=private
# Production also requires SUPABASE_SECRET_KEY (preferred) or SUPABASE_SERVICE_ROLE_KEY
# to sign OAuth state and persist verified Wynncraft connections.

# Sign-in through the shared platform. Nobody can sign in unless this is true
NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED=
# What to ask the platform for, to find accounts from before it: nothing, "discord" or "discord google"
NEXT_PUBLIC_PLATFORM_OLD_ACCOUNT_SCOPES=
PLATFORM_URL=
PLATFORM_CLIENT_ID=
PLATFORM_CLIENT_SECRET=
# The secret the database API checks tokens with. It can act as any user, so only the server may have it
SUPABASE_JWT_SECRET=
```

On the platform, register `/api/platform/callback` on the site as the redirect URL and `/api/platform/logout` as the logout URL.
Before the platform sign-in migrations, run [`auth-grants.sql`](tests/stack/auth-grants.sql) as the database's `postgres` user.
Run it again after it changes.

Accounts from before the platform signed in with Discord or Google. `NEXT_PUBLIC_PLATFORM_OLD_ACCOUNT_SCOPES` asks for the
player's Discord ID, or their Discord and Google IDs, and moves the saved items and trades of an old account with the same ID
to the player, once. An ID without an old account isn't saved. The platform has to allow the app to ask for them first; until
then, people sign in without it. Keep the `auth` tables: they say which old account belongs to which ID.

Set `PGRST_DB_PRE_REQUEST=public.require_platform_sign_in` for PostgREST. Without it, the database API still accepts tokens
from Supabase Auth.

### 3. Run Development Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

### Discord Silverbull Command

The Discord interactions endpoint lives at:

```text
https://wynnmarket.com/api/discord/interactions
```

Set that URL in the Discord Developer Portal under **General Information** â†’ **Interactions Endpoint URL**.

After the Discord env vars are available locally, register the slash command:

```bash
npm run discord:register
```

This registers:

```text
/silverbull set price:<number> notes:<optional>
/silverbull current
/silverbull history limit:<optional>
```

Only Discord user IDs listed in `SILVERBULL_ADMIN_DISCORD_IDS` can use the commands.

## Project Structure

```
src/
├── app/
│   ├── page.tsx                 # Trademarket listing page
│   ├── items/[name]/page.tsx    # Item detail page with price chart
│   └── api/
│       ├── listings/route.ts    # Proxy to Wynnventory API
│       ├── items/route.ts       # Get tracked items
│       ├── history/[name]/      # Price history
│       └── stats/[name]/        # Item stats
├── components/
│   ├── ui/                      # shadcn components
│   ├── item-group.tsx           # Collapsible item group
│   ├── listing-row.tsx          # Single listing display
│   ├── price-chart.tsx          # Price history chart
│   ├── stats-cards.tsx          # Summary stat cards
│   ├── filters.tsx              # Search/filter controls
│   ├── trend-badge.tsx          # Rising/falling/stable badge
│   └── rarity-badge.tsx         # Item rarity badge
└── lib/
    ├── supabase.ts              # Supabase client
    ├── wynnventory.ts           # Wynnventory API client
    └── utils.ts                 # Utilities (formatPrice, timeAgo, cn)
```

## Deployment

The `Dockerfile` builds two images: `web` (the site) and `jobs` (the price jobs, on their own schedule).

```bash
docker build --target web \
  --build-arg NEXT_PUBLIC_SITE_URL=https://example.com \
  --build-arg NEXT_PUBLIC_SUPABASE_URL=https://example.com \
  --build-arg NEXT_PUBLIC_SUPABASE_ANON_KEY=... \
  -t wynnmarket-web .
docker build --target jobs -t wynnmarket-jobs .
```

`NEXT_PUBLIC_*` values are fixed when the image is built. Add
`NEXT_PUBLIC_PLATFORM_SIGN_IN_ENABLED=true` to let people sign in, `NEXT_PUBLIC_PLATFORM_OLD_ACCOUNT_SCOPES` to find their
old accounts, or `NEXT_PUBLIC_SIGN_IN_ENABLED=false` to hide every sign-in button. Everything else is read at runtime. Set
`SUPABASE_URL` to an internal address if the server should not reach the database API through the public one. Run the site
behind Cloudflare and nothing else: rate limits trust its `CF-Connecting-IP` header.

The `jobs` image needs `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `WYNNVENTORY_API_KEY`. It does the work of the cron
jobs in a hosted Supabase project, so don't run both.

## License

Source code is released under the [GNU Affero General Public License v3.0](LICENSE). Wynncraft game assets and the bundled font are not covered by it; see [NOTICE](NOTICE) for details.
