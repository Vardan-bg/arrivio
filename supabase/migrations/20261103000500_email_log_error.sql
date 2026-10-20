-- Provider failure detail on the send log.
--
-- `email_log` used to record only a boolean, so a failed send (Resend 403
-- sandbox recipient, bad API key, rate limit) was invisible in diagnostics —
-- the admin dashboard could only count `sent = false`. Store the reason from
-- the provider response (or the thrown error), capped by the writer.
-- Backend-only table: RLS stays enabled with no policies.

ALTER TABLE public.email_log
    ADD COLUMN IF NOT EXISTS error text;
