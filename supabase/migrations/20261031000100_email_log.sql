-- Transactional-email send log.
--
-- Every Resend attempt (success or provider failure) is recorded here so
-- sendMail() can enforce a per-recipient daily cap: an erroneous loop or a
-- bulk cancellation fan-out cannot turn into a spam burst. RLS enabled with
-- NO policies — backend-only, exactly like `notifications` and
-- `payment_intents` (the backend's service-role connection bypasses RLS).

CREATE TABLE IF NOT EXISTS public.email_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    to_address text NOT NULL,
    kind text NOT NULL,
    sent boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.email_log OWNER TO postgres;

CREATE INDEX IF NOT EXISTS email_log_recipient_created_idx ON public.email_log USING btree (to_address, created_at DESC);

ALTER TABLE ONLY public.email_log
    ADD CONSTRAINT email_log_pkey PRIMARY KEY (id);

ALTER TABLE public.email_log ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.email_log TO service_role;
