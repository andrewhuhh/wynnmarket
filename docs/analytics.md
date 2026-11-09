# Analytics Tracking Plan

WynnMarket uses PostHog for behavioral analytics and Supabase as the source of truth for account and persisted-product state.

## Sources Of Truth

- Auth accounts: Supabase `auth.users`
- Auth provider mix: Supabase `auth.users.raw_app_meta_data.provider`
- Signed-in existence and recency: Supabase `auth.users.last_sign_in_at`
- Saved-item persistence: Supabase `public.saved_items`
- Wynncraft profile linking: Supabase `public.wynncraft_connections`
- Behavioral funnels and UI usage: PostHog named events

PostHog can be undercounted by browser blockers, privacy settings, network failures, and disabled JavaScript. Do not use PostHog as the accounting layer for auth, saved rows, or linked profiles.

## Event Naming

Use lowercase snake case. Prefer verbs that describe the user or system action:

- `*_opened`
- `*_clicked`
- `*_submitted`
- `*_succeeded`
- `*_failed`
- `*_changed`
- `*_selected`

Avoid relying on autocapture text for product decisions. Autocapture is useful for exploration, not durable dashboards.

## Privacy And Cardinality

Do not capture:

- Email addresses
- Raw OAuth tokens or session values
- Raw Wynnbuilder hashes
- Full URLs containing user-provided query strings
- Free-form feedback content in analytics events

Use low-cardinality properties:

- `source`
- `provider`
- `action`
- `page`
- `pool`
- `week`
- `year`
- `result`
- `error_type`
- Booleans such as `has_query`, `has_custom_slug`, `force_refresh`

Item names are acceptable for item-level product analytics because they are public catalog identifiers, but avoid using user-entered text as a property.

## Current Core Events

### Auth

- `auth_dialog_requested`
  - When a feature asks the account dialog to open.
  - Properties: `source`
- `auth_dialog_opened`
  - When the sign-in dialog becomes visible.
  - Properties: `source`
- `auth_provider_clicked`
  - When a user chooses a provider.
  - Properties: `provider`
- `auth_oauth_started`
  - After Supabase accepts the OAuth start call.
  - Properties: `provider`
- `auth_oauth_failed`
  - When the OAuth start call fails client-side.
  - Properties: `provider`, `error_type`
- `auth_signed_in`
  - When the client receives a signed-in session.
  - Properties: `provider`, `has_wynncraft_connection`
- `auth_signed_out`
  - When the client confirms sign-out.
  - Properties: `source`

Supabase remains the canonical source for account counts.

### Command Menu

- `command_menu_opened`
  - Properties: `source`
- `command_menu_action_selected`
  - Properties: `action_id`, `action_type`, `has_query`
- `command_menu_item_selected`
  - Properties: `item_name`, `item_rarity`, `item_type`, `has_query`

### Wynnbuilder

- `wynnbuilder_decode_submitted`
  - Properties: `source`, `force_refresh`, `input_type`
- `wynnbuilder_decode_succeeded`
  - Properties: `source`, `force_refresh`, `slot_count`, `priced_slot_count`, `crafted_slot_count`, `unmatched_slot_count`, `version_id`
- `wynnbuilder_decode_failed`
  - Properties: `source`, `force_refresh`, `error_type`
- `wynnbuilder_share_copied`
  - Properties: `has_custom_slug`
- `wynnbuilder_share_copy_failed`
  - Properties: `has_custom_slug`
- `wynnbuilder_build_saved`
  - When a successfully decoded build is saved to local history.
  - Properties: `has_custom_name`
- `wynnbuilder_builds_page_viewed`
  - Properties: `saved_build_count`
- `wynnbuilder_build_opened`
  - When a saved build is opened to decode again with fresh prices.
  - Properties: `has_custom_name`, `version_name`
- `wynnbuilder_build_deleted`
  - Properties: `had_custom_name`
- `wynnbuilder_build_renamed`
  - Properties: `has_custom_name`

### Pool Pages

- `pool_week_changed`
  - Properties: `pool`, `year`, `week`, `is_current`
- `pool_current_week_clicked`
  - Properties: `pool`
- `pool_region_selected`
  - Properties: `pool`, `region`, `source`
- `pool_item_clicked`
  - Properties: `pool`, `item_name`, `item_rarity`, `item_type`, `region`
- `raid_gambit_clicked`
  - Properties: `gambit_name`

Pageview counts remain useful for broad loot-vs-raid popularity, but week-navigation events show deeper feature use.

### Market And Item Detail

- `market_item_clicked`
  - Properties: `item_name`, `item_rarity`, `item_type`, `active_tab`, `has_listings`, `is_saved`, `source`
- `item_chart_range_changed`
  - Properties: `item_name`, `range`
- `item_listings_sorted`
  - Properties: `item_name`, `column`, `direction`
- `item_listings_load_more_clicked`
  - Properties: `item_name`, `shown_count`, `total_count`
- `item_name_copied`
  - Properties: `item_name`, `source`
- `item_external_link_clicked`
  - Properties: `item_name`, `destination`
- `price_estimator_opened`
  - Properties: `item_name`, `source`
- `price_estimator_toggled`
  - Properties: `surface`, `open`
- `price_estimator_mode_changed`
  - Properties: `surface`, `mode`
- `price_estimator_modifier_changed`
  - Properties: `surface`, `modifier`

### Trade Board

- `trade_listing_create_started`
  - Once when the create page resolves the visitor's listing access state.
  - Properties: `access` (`signed_out`, `connection_required`, or `ready`)
  - Measures create intent, including visitors blocked by a prerequisite; it does not mean an item was selected or the form was submitted.
- `trade_listing_item_selected`
  - When a catalog item is selected and its trade item data resolves successfully.
  - Properties: `item_name`, `side`

Before the access property was introduced, `trade_listing_create_started` fired only after item selection and used `item_name` and `side`. Annotate that instrumentation boundary when comparing historical create-start counts.

### Settings And Utility Controls

- `currency_selector_opened`
  - Properties: `source`
- `currency_changed`
  - Properties: `currency`, `emerald_unit`, `source`
- `currency_converter_changed`
  - Properties: `unit`, `has_value`
- `external_link_clicked`
  - Properties: `destination`, `source`
- `changelog_opened`
  - Properties: `source`

### Saved Items

- `saved_filters_cleared`
  - Properties: `saved_count`, `has_query`
- `saved_watchlist_cleared`
  - Properties: `item_count`, `is_authenticated`
- `saved_local_items_import_started`
  - Properties: `local_only_count`
- `saved_local_items_import_succeeded`
  - Properties: `imported_count`
- `saved_local_items_import_failed`
  - Properties: `error_type`

### Wynncraft Profile

- `wynncraft_link_started`
- `wynncraft_link_failed`
- `wynncraft_disconnect_succeeded`
- `wynncraft_disconnect_failed`
- `wynncraft_profile_refresh_succeeded`
- `wynncraft_profile_refresh_failed`
- `wynncraft_character_selected`

Use Supabase `wynncraft_connections` for exact linked-account counts.

## Implementation Notes

- Use `trackEvent` from `src/lib/analytics.ts`.
- Use `createPersonProfile: true` only for meaningful intent events where anonymous users should be profiled.
- Prefer server-side capture for critical conversion events when an API route can observe the outcome reliably.
- Keep property values stable enough to build dashboards without query rewrites.
