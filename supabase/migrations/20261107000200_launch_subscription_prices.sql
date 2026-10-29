-- Launch monthly USD catalog prices. Keep the same plan IDs, kinds, features
-- and limits. Paid periods and in-flight checkout snapshots are immutable.
update public.subscription_plans as plan
set price_monthly = launch.price
from (values
  ('free', 'owner', 0.00::numeric),
  ('consumer_free', 'consumer', 0.00::numeric),
  ('premium', 'owner', 20.00::numeric),
  ('consumer_premium', 'consumer', 3.00::numeric),
  ('consumer_pro', 'consumer', 7.00::numeric)
) as launch(id, kind, price)
where plan.id = launch.id and plan.kind::text = launch.kind;
