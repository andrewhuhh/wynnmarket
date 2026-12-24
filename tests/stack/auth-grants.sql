-- Run as postgres once Supabase Auth has made its tables. Safe to run again.
-- The project's tables refer to its users, and platform sign-in adds a user that is only an ID.
GRANT REFERENCES ON auth.users TO wynnmarket;
GRANT INSERT (id) ON auth.users TO service_role;
