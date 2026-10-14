-- Queue timezone is authoritative; remove the unused, unreleased org clock settings.
ALTER TABLE public.organizations DROP COLUMN operations_timezone, DROP COLUMN operations_day_start;
-- Organization shifts are shared across its queues. Standalone queues have their own scope.
ALTER TABLE public.operator_shifts ALTER COLUMN org_id DROP NOT NULL;
ALTER TABLE public.operator_shifts ADD COLUMN queue_id uuid;
ALTER TABLE public.operator_shifts ADD CONSTRAINT operator_shifts_scope CHECK ((org_id IS NULL) <> (queue_id IS NULL));
ALTER TABLE public.operations_service_sessions ALTER COLUMN org_id DROP NOT NULL;
CREATE INDEX operations_sessions_queue ON public.operations_service_sessions(queue_id,started_at);
CREATE OR REPLACE FUNCTION public.operations_capture_ticket() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE org uuid; t timestamptz := clock_timestamp(); actor uuid; participants uuid[]; p uuid;
BEGIN
 SELECT organization_id INTO org FROM queues WHERE id=NEW.queue_id;

 IF TG_OP='UPDATE' AND (NEW.status,NEW.assignment_id,NEW.slot_start,NEW.ticket_number)
   IS NOT DISTINCT FROM (OLD.status,OLD.assignment_id,OLD.slot_start,OLD.ticket_number) THEN RETURN NEW; END IF;
 actor := nullif(current_setting('arrivio.actor_id',true),'')::uuid;
 IF org IS NOT NULL THEN
 INSERT INTO operations_ticket_events(org_id,queue_id,ticket_id,at,status,assignment_id,ticket_number,
   slot_start,service_start,completion_time,actor_id,reason)
 VALUES(org,NEW.queue_id,NEW.id,t,NEW.status,NEW.assignment_id,NEW.ticket_number,NEW.slot_start,
   NEW.service_start_time,NEW.completion_time,actor,nullif(current_setting('arrivio.reason',true),''));
 END IF;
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
