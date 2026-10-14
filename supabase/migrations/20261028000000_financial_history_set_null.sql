-- I11: keep financial history when an account is deleted.
--
-- tickets and payment_intents are revenue/audit rows of the QUEUE's
-- organization, so deleting a customer account must not erase them (CASCADE
-- removed paid tickets bought in other orgs' queues, plus payment audit rows).
-- The user reference is blanked instead; amounts, dates and the queue/org link
-- stay. Mirrors attendance_registrations.user_id (on delete set null).
--
-- Reads that assumed a non-null user render "deleted user"; the reminder
-- scheduler skips null-user tickets (notifications.user_id stays NOT NULL).

alter table public.tickets drop constraint tickets_user_id_fkey;
alter table public.tickets alter column user_id drop not null;
alter table public.tickets
  add constraint tickets_user_id_fkey foreign key (user_id)
  references public.profiles(id) on delete set null;

alter table public.payment_intents drop constraint payment_intents_user_id_fkey;
alter table public.payment_intents alter column user_id drop not null;
alter table public.payment_intents
  add constraint payment_intents_user_id_fkey foreign key (user_id)
  references public.profiles(id) on delete set null;
