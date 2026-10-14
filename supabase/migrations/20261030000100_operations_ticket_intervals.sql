-- Avoid scanning every historical event to reconstruct the start of today.
ALTER TABLE public.operations_ticket_events ADD COLUMN effective_to timestamptz;
WITH ordered AS (
 SELECT id, lead(at) OVER (PARTITION BY ticket_id ORDER BY at,id) next_at
 FROM public.operations_ticket_events
) UPDATE public.operations_ticket_events e SET effective_to=o.next_at FROM ordered o WHERE o.id=e.id;
CREATE UNIQUE INDEX operations_ticket_events_current ON public.operations_ticket_events(ticket_id) WHERE effective_to IS NULL;
CREATE INDEX operations_ticket_events_overlap ON public.operations_ticket_events(org_id,effective_to,at);
CREATE INDEX operations_ticket_events_active_overlap ON public.operations_ticket_events(org_id,effective_to,at)
  WHERE status IN ('waiting','called','in_progress');
CREATE FUNCTION public.operations_close_ticket_interval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE operations_ticket_events SET effective_to=NEW.at
 WHERE ticket_id=NEW.ticket_id AND effective_to IS NULL;
 RETURN NEW;
END $$;

-- Recording begins after the entire baseline is installed, not at its first row.
CREATE TABLE public.operations_history_epoch (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 started_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.operations_history_epoch ENABLE ROW LEVEL SECURITY;
INSERT INTO public.operations_history_epoch DEFAULT VALUES;
CREATE TRIGGER operations_ticket_interval BEFORE INSERT ON public.operations_ticket_events
FOR EACH ROW EXECUTE FUNCTION public.operations_close_ticket_interval();
REVOKE ALL ON FUNCTION public.operations_close_ticket_interval() FROM PUBLIC;

-- Carry measured participants through a redirect; the staff clicking redirect
-- is not automatically the employee performing the service.
CREATE OR REPLACE FUNCTION public.operations_capture_ticket() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE org uuid; t timestamptz := clock_timestamp(); actor uuid; participants uuid[]; p uuid;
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
     SELECT array_agg(operator_id) INTO participants FROM operations_service_sessions WHERE ticket_id=NEW.id AND ended_at IS NULL;
     UPDATE operations_service_sessions SET ended_at=t,outcome=CASE WHEN NEW.status='in_progress' THEN 'redirected' ELSE NEW.status::text END
       WHERE ticket_id=NEW.id AND ended_at IS NULL;
     IF NEW.status='in_progress' AND participants IS NOT NULL THEN
       FOREACH p IN ARRAY participants LOOP
         INSERT INTO operations_service_sessions(org_id,queue_id,ticket_id,assignment_id,operator_id,started_at)
         VALUES(org,NEW.queue_id,NEW.id,NEW.assignment_id,p,t);
       END LOOP;
     END IF;
   END IF;
   IF NEW.status='in_progress' AND OLD.status<>'in_progress' THEN
     INSERT INTO operations_service_sessions(org_id,queue_id,ticket_id,assignment_id,operator_id,started_at)
     VALUES(org,NEW.queue_id,NEW.id,NEW.assignment_id,actor,t);
   END IF;
 END IF;
 RETURN NEW;
END $$;
