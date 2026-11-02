-- Explicit registration consent for social sign-in.
--
-- The OAuth state now carries whether the person ticked the consent box on the
-- client. Account creation (and only creation) requires it, so a new account
-- cannot be registered through the sign-in screen or a hand-built start URL.
-- Existing identities/accounts still sign in without a consent box.

alter table public.oauth_login_states
    add column if not exists accepted_terms boolean not null default false;
