-- J9 subscription promise alignment.
--
-- `forecast_basic` / `forecast_personal` described the retired forecast
-- windows (the live slot-delay dots are free and ungated). Remove the dead
-- flags instead of selling them. Booking reminders are now enforced in
-- backend/src/lib/reminders.ts for active consumer plans that include
-- `reminders`, so the Personal copy can finally be true.

update public.subscription_plans
set
  features = features - 'forecast_basic',
  feature_list = '[
    "Live slot-delay estimate",
    "Booking and RSVP history"
  ]'::jsonb
where id = 'consumer_free';

update public.subscription_plans
set
  features = features - 'forecast_basic' - 'forecast_personal',
  feature_list = '[
    "Booking reminders before your slot",
    "Freed-slot alerts (up to 3 per month)",
    "Auto-apply freed slots"
  ]'::jsonb
where id = 'consumer_premium';

update public.subscription_plans
set
  features = features - 'forecast_basic' - 'forecast_personal',
  feature_list = '[
    "Booking reminders before your slot",
    "Freed-slot alerts (up to 3 per month)",
    "Auto-apply freed slots",
    "Client list",
    "Book for a client",
    "Paid / not-paid tracking",
    "Export to CSV"
  ]'::jsonb
where id = 'consumer_pro';

-- Owner plans never sold the forecast flags; drop the dead keys so no code can
-- mistake them for an entitlement.
update public.subscription_plans
set features = features - 'forecast_basic'
where id in ('free', 'premium');

notify pgrst, 'reload schema';
