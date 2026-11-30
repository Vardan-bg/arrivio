-- Optional reasoning effort per AI connection. OpenCode Go accepts OpenAI-style
-- `reasoning_effort`; `none` disables thinking on models that support it
-- (e.g. Hy4 Flash). Empty keeps the model's default.
alter table public.ai_connections add column reasoning text;

alter table public.ai_connections
  add constraint ai_connections_reasoning_check
  check (
    reasoning is null
    or reasoning in ('none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max')
  );
