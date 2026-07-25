-- Paid queues: pricing config
ALTER TABLE queues ADD COLUMN is_paid boolean NOT NULL DEFAULT false;
ALTER TABLE queues ADD COLUMN ticket_price numeric(10,2);
ALTER TABLE queues ADD COLUMN currency text NOT NULL DEFAULT 'USD';
ALTER TABLE queues ADD CONSTRAINT queues_price_check CHECK (
  (is_paid = false AND ticket_price IS NULL) OR
  (is_paid = true AND ticket_price IS NOT NULL AND ticket_price > 0)
);

-- Ticket payment tracking
ALTER TABLE tickets ADD COLUMN payment_status text NOT NULL DEFAULT 'pending';
ALTER TABLE tickets ADD COLUMN payment_id text;
ALTER TABLE tickets ADD COLUMN amount_paid numeric(10,2);
ALTER TABLE tickets ADD COLUMN platform_fee numeric(10,2);
ALTER TABLE tickets ADD COLUMN org_payout numeric(10,2);
ALTER TABLE tickets ADD COLUMN currency text;
ALTER TABLE tickets ADD CONSTRAINT tickets_payment_status_check CHECK (
  payment_status IN ('pending', 'paid', 'refunded', 'failed')
);

-- Organization subscription
ALTER TABLE organizations ADD COLUMN subscription_tier text NOT NULL DEFAULT 'free';
ALTER TABLE organizations ADD COLUMN subscription_start timestamptz;
ALTER TABLE organizations ADD COLUMN subscription_end timestamptz;
ALTER TABLE organizations ADD COLUMN commission_rate numeric(5,4) DEFAULT 0.0300;
ALTER TABLE organizations ADD COLUMN flat_fee numeric(10,2) DEFAULT 0.50;

-- Subscription plans reference table
CREATE TABLE subscription_plans (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text,
  price_monthly numeric(10,2) NOT NULL,
  commission_rate numeric(5,4) NOT NULL,
  flat_fee numeric(10,2) NOT NULL,
  max_queues integer,
  features jsonb NOT NULL DEFAULT '[]',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Default plans
INSERT INTO subscription_plans (id, name, description, price_monthly, commission_rate, flat_fee, max_queues, features, sort_order) VALUES
('free', 'Free', 'For small teams testing the platform', 0, 0.0300, 0.50, 1, '["1 active queue", "Basic booking", "Manual verification", "Standard commission (3% + $0.50)"]', 1),
('premium', 'Premium', 'For growing businesses', 99, 0.0200, 0.30, NULL, '["Unlimited queues", "Lower commission (2% + $0.30)", "QR auto check-in", "Analytics dashboard", "Priority support"]', 2);

-- Payouts table
CREATE TABLE payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  total_tickets integer NOT NULL DEFAULT 0,
  total_revenue numeric(10,2) NOT NULL DEFAULT 0,
  total_commission numeric(10,2) NOT NULL DEFAULT 0,
  net_payout numeric(10,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending',
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE payouts ADD CONSTRAINT payouts_status_check CHECK (
  status IN ('pending', 'processing', 'paid', 'failed')
);
