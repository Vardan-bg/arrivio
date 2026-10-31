update public.subscription_plans
set feature_list = to_jsonb(array[
  '1 active queue',
  'Basic booking',
  'Manual verification',
  'Standard commission rate when ticket payments are enabled'
])
where id = 'free';

update public.subscription_plans
set feature_list = to_jsonb(array[
  'Unlimited queues',
  'Lower commission rate when ticket payments are enabled',
  'QR auto check-in',
  'Analytics dashboard',
  'Priority support'
])
where id = 'premium';
