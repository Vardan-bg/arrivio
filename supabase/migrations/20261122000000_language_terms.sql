-- Admin-curated UI-locale terminology (glossary).
--
-- Some English UI words (push, hash, fallback, ...) are repeatedly left
-- untranslated by both AI models and the dedicated text APIs, and the correct
-- rendering is a product decision, not something a model infers reliably.
-- An admin pins the approved rendering here; the locale-translation worker
-- injects the matching rows into its prompt as mandatory terminology for
-- every future generation of that language. RLS enabled with NO policies —
-- backend-only, exactly like `notifications` and `email_log` (the backend's
-- service-role connection bypasses RLS).

CREATE TABLE IF NOT EXISTS public.language_terms (
    code text NOT NULL,
    source text NOT NULL,
    translation text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.language_terms OWNER TO postgres;

ALTER TABLE ONLY public.language_terms
    ADD CONSTRAINT language_terms_pkey PRIMARY KEY (code, source);

ALTER TABLE public.language_terms ENABLE ROW LEVEL SECURITY;

GRANT ALL ON TABLE public.language_terms TO service_role;
