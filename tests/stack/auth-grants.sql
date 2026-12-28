-- Run as postgres once Supabase Auth has made its tables. Safe to run again.
-- The project's tables refer to its users, and platform sign-in adds a user that is only an ID.
GRANT REFERENCES ON auth.users TO wynnmarket;
GRANT INSERT (id) ON auth.users TO service_role;
-- Old accounts are found by the Discord or Google ID they signed in with. No other column, because the rest has names and email addresses.
GRANT SELECT (user_id, provider, provider_id) ON auth.identities TO service_role;
