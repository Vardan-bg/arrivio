-- N8 subscription packaging: guest import stays in Free; outcome reporting,
-- feedback + next-event invitations, signed webhooks and website embeds are
-- Premium owner features. Consumer plans are unchanged.
update public.subscription_plans
set
  description = 'For small teams testing the platform',
  features = features || '{"attendance_import": true}'::jsonb,
  feature_list = '[
    "1 active queue",
    "Basic booking",
    "Manual verification",
    "CSV guest import",
    "Standard commission rate when ticket payments are enabled"
  ]'::jsonb
where id = 'free';

update public.subscription_plans
set
  description = 'For growing businesses that run events and need retention, integrations and reporting',
  features = features || '{
    "attendance_import": true,
    "attendance_feedback": true,
    "attendance_funnel": true,
    "attendance_next_event_invites": true,
    "attendance_embed": true,
    "webhooks": true
  }'::jsonb,
  feature_list = '[
    "Unlimited queues",
    "Lower commission rate when ticket payments are enabled",
    "QR auto check-in",
    "Analytics dashboard, attendance outcomes and funnel",
    "Post-event feedback and next-event invitations",
    "Signed webhooks",
    "Website embed",
    "Priority support"
  ]'::jsonb
where id = 'premium';

notify pgrst, 'reload schema';
