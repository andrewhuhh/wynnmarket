# Discord Integration

This repo has three Discord-related surfaces:

- Discord application commands handled by the Next.js API.
- Public community API endpoints that can be used by Discord bots or community tools.
- Discord webhooks for product feedback, surveys, chat forwarding, and Silverbull screenshot submissions.

## Application Commands

Command registration is defined in `scripts/register-discord-commands.mjs` and exposed through:

```bash
npm run discord:register
```

The script reads `.env.local` via `node --env-file=.env.local`.

Registered command groups:

- `/price item:<name>` looks up WynnMarket pricing for an item.
- `/predict item:<name> stats:<apiName=roll,...> rerolls:<count> shiny:<true|false>` predicts item price from stat roll percentages.
- `/silverbull current` returns the latest Silverbull Share price.
- `/silverbull history limit:<1-10>` returns recent Silverbull Share prices.
- `/silverbull set price:<emeralds> notes:<optional>` writes a new Silverbull Share price. This is restricted to configured Discord user IDs.

If `DISCORD_GUILD_ID` is set, commands are registered to that guild. If it is omitted, commands are registered globally.

## Interactions Route

Discord interactions are handled by:

```text
POST /api/discord/interactions
```

Implementation:

```text
src/app/api/discord/interactions/route.ts
```

Behavior:

- Verifies Discord request signatures with `DISCORD_PUBLIC_KEY`.
- Handles Discord PING requests.
- Defers longer command work and edits the original Discord response.
- Rate-limits public read commands through `checkApiRateLimit`.
- Reads and writes `silverbull_share_prices` through the Supabase admin client.
- Uses `SILVERBULL_ADMIN_DISCORD_IDS` to authorize `/silverbull set`.

Discord endpoint URL:

```text
https://wynnmarket.com/api/discord/interactions
```

## Community API

These endpoints expose the same community-facing data used by the Discord commands.

```text
GET /api/community/items/price?item=Collapse
POST /api/community/items/predict
GET /api/community/silverbull?mode=current
GET /api/community/silverbull?mode=history&limit=5
```

Implementations:

- `src/app/api/community/items/price/route.ts`
- `src/app/api/community/items/predict/route.ts`
- `src/app/api/community/silverbull/route.ts`

Rate limits:

- Item price: 60 requests per IP per minute.
- Item prediction: 30 requests per IP per minute.
- Silverbull: 60 requests per IP per minute.

Prediction request body:

```json
{
  "item": "Collapse",
  "statRolls": {
    "spellDamage": 92,
    "mainAttackDamage": 80
  },
  "rerollCount": 2,
  "isShiny": false
}
```

`stats` can also be provided as a string, for example:

```json
{
  "item": "Collapse",
  "stats": "spellDamage=92,mainAttackDamage=80",
  "rerollCount": 2
}
```

## Webhooks

Feedback submissions:

- Route: `POST /api/feedback`
- Implementation: `src/app/api/feedback/route.ts`
- Env var: `DISCORD_FEEDBACK_WEBHOOK_URL`
- Sends feedback category, message, optional email, and timestamp as a Discord embed.

Survey response submissions:

- Routes: `POST /api/survey/discovery`, `POST /api/survey/extended`, `POST /api/survey/usefulness`
- Implementation: `src/lib/survey-responses.ts`
- Env var: `DISCORD_SURVEY_RESPONSE_WEBHOOK_URL`
- Sends survey responses as Discord embeds while also attempting to store them in Supabase.

Silverbull screenshot submissions:

- Route: `POST /api/silverbull-price`
- Implementation: `src/app/api/silverbull-price/route.ts`
- Env var: `DISCORD_SILVERBULL_WEBHOOK_URL`
- Accepts a screenshot file and optional player name, then forwards the image to Discord.

Chat message forwarding:

- Route: `POST /api/chat/messages`
- Implementation: `src/app/api/chat/messages/route.ts`
- Env var: `DISCORD_MESSAGES_WEBHOOK_URL`
- Stores chat messages in Supabase and forwards them to Discord without blocking the API response.

Updates channel:

- Env var: `DISCORD_UPDATES_CHANNEL_WEBHOOK_URL`
- Not used by application code.
- Reserved for manual agent-requested changelog/update posts only. It must not be called automatically or without explicit user approval for the exact message being sent.

## Environment Variables

Command registration:

- `DISCORD_APPLICATION_ID`
- `DISCORD_BOT_TOKEN`
- `DISCORD_GUILD_ID` optional; guild-scoped registration when set, global registration when omitted.

Interactions:

- `DISCORD_APPLICATION_ID`
- `DISCORD_PUBLIC_KEY`
- `SILVERBULL_ADMIN_DISCORD_IDS` comma-separated Discord user IDs allowed to run `/silverbull set`.
- `DISCORD_COMMUNITY_RATE_LIMIT_MAX` optional override for general command read limits. Default: 12 per user, per scope, per minute.
- `DISCORD_COMMUNITY_ITEM_RATE_LIMIT_MAX` optional override for item command limits. Default: 8 per user, per scope, per minute.
- `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_SUPABASE_URL`

Webhooks:

- `DISCORD_FEEDBACK_WEBHOOK_URL`
- `DISCORD_SURVEY_RESPONSE_WEBHOOK_URL`
- `DISCORD_SILVERBULL_WEBHOOK_URL`
- `DISCORD_MESSAGES_WEBHOOK_URL`
- `DISCORD_UPDATES_CHANNEL_WEBHOOK_URL` manual agent-use only; not read by app code.

## Database Dependencies

Discord command rate limits and community API rate limits use the shared API rate-limit storage through `src/lib/api-rate-limit.ts`.

Silverbull commands and community Silverbull endpoints use:

```text
silverbull_share_prices
```

The setup SQL for this table is in:

```text
scripts/004_create_silverbull_share_prices.sql
```
