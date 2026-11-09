# Scripts

Operational scripts for database setup, maintenance, Discord command registration, and price-model generation live here.

Run scripts from the repository root unless a script-specific README says otherwise. Do not commit generated outputs, local archives, logs, credentials, or Python cache files.

## Top-Level Scripts

| Path | Purpose | Mutates data? | Notes |
| --- | --- | --- | --- |
| `004_create_silverbull_share_prices.sql` | Creates the `silverbull_share_prices` table, policies, indexes, and seed row. | Yes | Run manually against Supabase/Postgres when setting up Silverbull share prices. |
| `005_create_survey_responses.sql` | Creates survey response tables, RLS policies, and indexes. | Yes | Stores anonymous survey responses for aggregate analysis. |
| `006_add_extended_survey_contact.sql` | Adds optional follow-up contact info to extended survey responses. | Yes | Schema migration for survey follow-up fields. |
| `007_add_usefulness_survey_reason.sql` | Adds optional reason capture for usefulness survey ratings. | Yes | Schema migration for survey feedback diagnostics. |
| `008_add_latest_listings_index.sql` | Adds an index for latest listing lookups. | Yes | Database performance migration. |
| `009_create_generic_survey_responses.sql` | Creates the campaign-based generic survey response table. | Yes | Stores flexible JSONB survey responses keyed by campaign and survey type. |
| `010_harden_rpc_permissions.sql` | Revokes public execution of write/maintenance RPCs and pins function search paths. | Yes | Apply manually after deploying service-role RPC callers; keeps read-path RPCs available to anon. |
| `011_revoke_public_execute_maintenance_rpcs.sql` | Revokes EXECUTE from the PUBLIC pseudo-role on write/maintenance RPCs. | Yes | Required follow-up to 010; without it anon still inherits EXECUTE via PUBLIC. |
| `archive-listings.py` | Archives old `public.listings` rows into verified monthly local files. | Reads DB, writes local files | Requires `SUPABASE_DB_URL`; see `listings-archive-workflow.md`. |
| `prune-archived-listings.py` | Deletes old `public.listings` rows only after verified local archive manifests exist. | Yes, with `--apply` | Dry-run by default; see `listings-archive-workflow.md`. |
| `register-discord-commands.mjs` | Registers Discord slash commands for Silverbull price operations. | Yes, external Discord API | Requires Discord app credentials in environment variables. |

## Price Model Scripts

Price-model generation and loading scripts live under `scripts/price-models/`.

Read `scripts/price-models/README.md` before running them. The `scripts/price-models/data/` folder is generated output and is intentionally ignored by git.

## Listings Archive Workflow

Read `scripts/listings-archive-workflow.md` before archiving or pruning listings.

Important defaults:

- Archives are written under `archives/`, which is ignored by git.
- Pruning is a dry run unless `--apply` is provided.
- Pruning refuses to delete a month unless a verified `manifest.json` exists for that month.
- Copy `archives/` to a second backup location before pruning production rows.

## Git Hygiene

Commit:

- Reusable scripts.
- Schema SQL files.
- Workflow docs and READMEs.

Do not commit:

- `archives/`
- `logs/*.log`
- `scripts/price-models/data/`
- `__pycache__/`
- `*.pyc`
- `.env*` or credentials.
