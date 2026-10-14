-- Operational history is retained. No backdated reconstruction from current rows.
ALTER TABLE public.organizations ADD COLUMN operations_timezone text;
ALTER TABLE public.organizations ADD COLUMN operations_day_start integer NOT NULL DEFAULT 0
  CHECK (operations_day_start BETWEEN 0 AND 1439);
UPDATE public.organizations o SET operations_timezone = x.tz
FROM (SELECT organization_id, min(timezone) tz FROM public.queues
      GROUP BY organization_id HAVING count(DISTINCT timezone) = 1) x
WHERE o.id = x.organization_id;
ALTER TABLE public.queue_assignments ADD COLUMN archived_at timestamptz;

CREATE TABLE public.operations_config (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL, entity_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('queue','assignment','membership')),
  effective_from timestamptz NOT NULL DEFAULT clock_timestamp(),
  effective_to timestamptz, recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  data jsonb NOT NULL,
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX operations_config_day ON public.operations_config(org_id, effective_from);
CREATE INDEX operations_config_overlap ON public.operations_config(org_id, effective_to);
CREATE UNIQUE INDEX operations_config_current ON public.operations_config(kind,entity_id)
  WHERE effective_to IS NULL;
CREATE TABLE public.operations_eligibility (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL, operator_id uuid NOT NULL, assignment_id uuid NOT NULL,
  effective_from timestamptz NOT NULL DEFAULT clock_timestamp(), effective_to timestamptz,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX operations_eligibility_day ON public.operations_eligibility(org_id,effective_from,effective_to);
CREATE UNIQUE INDEX operations_eligibility_current ON public.operations_eligibility(operator_id,assignment_id)
  WHERE effective_to IS NULL;
CREATE TABLE public.operator_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL,
  operator_id uuid NOT NULL, started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_at timestamptz, CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX operator_shifts_one_open ON public.operator_shifts(operator_id) WHERE ended_at IS NULL;
CREATE INDEX operator_shifts_day ON public.operator_shifts(org_id,started_at,ended_at);
CREATE TABLE public.operator_availability (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  shift_id uuid NOT NULL REFERENCES public.operator_shifts(id),
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(), ended_at timestamptz,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX operator_availability_one_open ON public.operator_availability(shift_id) WHERE ended_at IS NULL;
CREATE TABLE public.operations_ticket_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id uuid NOT NULL, queue_id uuid NOT NULL, ticket_id uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL, assignment_id uuid, ticket_number text, slot_start timestamptz,
  service_start timestamptz, completion_time timestamptz,
  actor_id uuid, reason text, baseline boolean NOT NULL DEFAULT false
);
CREATE INDEX operations_ticket_events_day ON public.operations_ticket_events(org_id,at);
CREATE INDEX operations_ticket_events_ticket ON public.operations_ticket_events(org_id,ticket_id,at DESC,id DESC);
CREATE TABLE public.operations_service_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org_id uuid NOT NULL, queue_id uuid NOT NULL,
  ticket_id uuid NOT NULL, assignment_id uuid, operator_id uuid,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(), ended_at timestamptz,
  outcome text, start_known boolean NOT NULL DEFAULT true,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX operations_sessions_open_operator ON public.operations_service_sessions(operator_id)
  WHERE ended_at IS NULL AND operator_id IS NOT NULL;
CREATE UNIQUE INDEX operations_sessions_open_ticket_operator ON public.operations_service_sessions(ticket_id,operator_id)
  WHERE ended_at IS NULL AND operator_id IS NOT NULL;
CREATE INDEX operations_sessions_day ON public.operations_service_sessions(org_id,started_at,ended_at);

-- New ledgers have no customer PII, no cascading references, and no client writes.
ALTER TABLE public.operations_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operations_eligibility ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_shifts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operator_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operations_ticket_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operations_service_sessions ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.operations_capture_config() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r jsonb; previous jsonb; payload jsonb; org uuid; k text; t timestamptz := clock_timestamp();
BEGIN
  r := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_TABLE_NAME='queues' THEN
    k := 'queue'; org := (r->>'organization_id')::uuid;
    payload := jsonb_build_object('queueId',r->>'id','status',r->>'status','mode',r->>'mode',
      'slot_duration',r->'slot_duration','capacity',r->'capacity','working_hours',r->'working_hours',
      'timezone',r->>'timezone','calendar_horizon',r->>'calendar_horizon');
    payload := payload || jsonb_build_object('name', (SELECT name FROM queue_translations
      WHERE queue_id=(r->>'id')::uuid AND locale=r->>'default_locale'));
  ELSIF TG_TABLE_NAME='queue_assignments' THEN
    k := 'assignment'; org := coalesce((r->>'organization_id')::uuid,
      (SELECT organization_id FROM queues WHERE id=(r->>'queue_id')::uuid));
    payload := jsonb_build_object('name',r->>'name','queueId',r->>'queue_id','scope',r->>'scope',
      'parent_id',r->>'parent_id','archived_at',r->>'archived_at','operator_count',r->'operator_count');
  ELSE
    k := 'membership'; SELECT organization_id INTO org FROM queues WHERE id=(r->>'queue_id')::uuid;
    payload := jsonb_build_object('queueId',r->>'queue_id','operator_id',r->>'operator_id','status',r->>'status');
  END IF;
  IF org IS NULL THEN RETURN coalesce(NEW,OLD); END IF;
  SELECT data INTO previous FROM operations_config WHERE kind=k AND entity_id=(r->>'id')::uuid AND effective_to IS NULL FOR UPDATE;
  IF TG_OP<>'DELETE' AND previous IS NOT DISTINCT FROM payload THEN RETURN NEW; END IF;
  UPDATE operations_config SET effective_to=t WHERE kind=k AND entity_id=(r->>'id')::uuid AND effective_to IS NULL;
  IF TG_OP<>'DELETE' THEN
    INSERT INTO operations_config(org_id,entity_id,kind,effective_from,data) VALUES(org,(r->>'id')::uuid,k,t,payload);
  END IF;
  RETURN coalesce(NEW,OLD);
END $$;
CREATE TRIGGER operations_queue_config AFTER INSERT OR UPDATE OR DELETE ON public.queues
FOR EACH ROW EXECUTE FUNCTION public.operations_capture_config();
CREATE TRIGGER operations_assignment_config AFTER INSERT OR UPDATE OR DELETE ON public.queue_assignments
FOR EACH ROW EXECUTE FUNCTION public.operations_capture_config();
CREATE TRIGGER operations_membership_config AFTER INSERT OR UPDATE OR DELETE ON public.queue_operators
FOR EACH ROW EXECUTE FUNCTION public.operations_capture_config();
CREATE FUNCTION public.operations_capture_name() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  -- Touch the parent only for the source name; config trigger ignores unrelated edits.
  IF EXISTS(SELECT 1 FROM queues WHERE id=NEW.queue_id AND default_locale=NEW.locale) THEN
    UPDATE queues SET updated_at=clock_timestamp() WHERE id=NEW.queue_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER operations_queue_name AFTER INSERT OR UPDATE OF name ON public.queue_translations
FOR EACH ROW EXECUTE FUNCTION public.operations_capture_name();
CREATE FUNCTION public.operations_capture_eligibility() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r record; org uuid; t timestamptz := clock_timestamp();
BEGIN
  IF TG_OP IN ('DELETE','UPDATE') THEN
    UPDATE operations_eligibility SET effective_to=t WHERE operator_id=OLD.operator_id
      AND assignment_id=OLD.assignment_id AND effective_to IS NULL;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    SELECT coalesce(a.organization_id,q.organization_id) INTO org FROM queue_assignments a
      LEFT JOIN queues q ON q.id=a.queue_id WHERE a.id=NEW.assignment_id;
    IF org IS NOT NULL THEN
      INSERT INTO operations_eligibility(org_id,operator_id,assignment_id,effective_from)
      VALUES(org,NEW.operator_id,NEW.assignment_id,t) ON CONFLICT DO NOTHING;
    END IF;
  END IF;
  RETURN coalesce(NEW,OLD);
END $$;
CREATE TRIGGER operations_operator_eligibility AFTER INSERT OR UPDATE OR DELETE ON public.operator_assignments
FOR EACH ROW EXECUTE FUNCTION public.operations_capture_eligibility();
CREATE FUNCTION public.operations_capture_ticket() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE org uuid; t timestamptz := clock_timestamp(); actor uuid;
BEGIN
  SELECT organization_id INTO org FROM queues WHERE id=NEW.queue_id;
  IF org IS NULL THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND (NEW.status,NEW.assignment_id,NEW.slot_start,NEW.ticket_number)
    IS NOT DISTINCT FROM (OLD.status,OLD.assignment_id,OLD.slot_start,OLD.ticket_number) THEN RETURN NEW; END IF;
  actor := nullif(current_setting('arrivio.actor_id',true),'')::uuid;
  INSERT INTO operations_ticket_events(org_id,queue_id,ticket_id,at,status,assignment_id,ticket_number,
    slot_start,service_start,completion_time,actor_id,reason)
  VALUES(org,NEW.queue_id,NEW.id,t,NEW.status,NEW.assignment_id,NEW.ticket_number,NEW.slot_start,
    NEW.service_start_time,NEW.completion_time,actor,nullif(current_setting('arrivio.reason',true),''));
  IF TG_OP='UPDATE' THEN
    IF OLD.status='in_progress' AND (NEW.status<>'in_progress' OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id) THEN
      UPDATE operations_service_sessions SET ended_at=t,outcome=NEW.status
      WHERE ticket_id=NEW.id AND ended_at IS NULL;
    END IF;
    IF NEW.status='in_progress' AND (OLD.status<>'in_progress' OR NEW.assignment_id IS DISTINCT FROM OLD.assignment_id) THEN
      INSERT INTO operations_service_sessions(org_id,queue_id,ticket_id,assignment_id,operator_id,started_at)
      VALUES(org,NEW.queue_id,NEW.id,NEW.assignment_id,actor,t);
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER operations_ticket_change AFTER INSERT OR UPDATE ON public.tickets
FOR EACH ROW EXECUTE FUNCTION public.operations_capture_ticket();

-- Observation baseline: deliberately NOT dated to created_at.
UPDATE public.queues SET updated_at=updated_at;
UPDATE public.queue_assignments SET updated_at=updated_at;
UPDATE public.queue_operators SET status=status;
INSERT INTO public.operations_eligibility(org_id,operator_id,assignment_id)
SELECT coalesce(a.organization_id,q.organization_id),oa.operator_id,oa.assignment_id
FROM public.operator_assignments oa JOIN public.queue_assignments a ON a.id=oa.assignment_id
LEFT JOIN public.queues q ON q.id=a.queue_id
WHERE coalesce(a.organization_id,q.organization_id) IS NOT NULL ON CONFLICT DO NOTHING;
INSERT INTO public.operations_ticket_events(org_id,queue_id,ticket_id,status,assignment_id,ticket_number,
 slot_start,service_start,completion_time,baseline)
SELECT q.organization_id,t.queue_id,t.id,t.status,t.assignment_id,t.ticket_number,t.slot_start,
 t.service_start_time,t.completion_time,true FROM public.tickets t JOIN public.queues q ON q.id=t.queue_id
WHERE q.organization_id IS NOT NULL AND t.status IN ('waiting','called','in_progress');
INSERT INTO public.operations_service_sessions(org_id,queue_id,ticket_id,assignment_id,started_at,start_known)
SELECT q.organization_id,t.queue_id,t.id,t.assignment_id,clock_timestamp(),false
FROM public.tickets t JOIN public.queues q ON q.id=t.queue_id
WHERE q.organization_id IS NOT NULL AND t.status='in_progress';
UPDATE public.subscription_plans SET features=features || '{"operations_overview":true}'::jsonb
WHERE kind='owner' AND features->>'analytics_premium'='true';
REVOKE ALL ON FUNCTION public.operations_capture_config(), public.operations_capture_name(),
 public.operations_capture_eligibility(), public.operations_capture_ticket() FROM PUBLIC;
