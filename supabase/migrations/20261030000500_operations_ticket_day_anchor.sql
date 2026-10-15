-- Keep the immutable creation anchor with retained operational history. Needed
-- for read-time day closure of unscheduled tickets; never write a closing outcome.
ALTER TABLE public.operations_ticket_events ADD COLUMN ticket_created_at timestamptz;
UPDATE public.operations_ticket_events e SET ticket_created_at=t.created_at
FROM public.tickets t WHERE t.id=e.ticket_id;

CREATE FUNCTION public.operations_capture_ticket_creation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.ticket_created_at IS NULL THEN
    SELECT created_at INTO NEW.ticket_created_at FROM tickets WHERE id=NEW.ticket_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER operations_ticket_creation BEFORE INSERT ON public.operations_ticket_events
FOR EACH ROW EXECUTE FUNCTION public.operations_capture_ticket_creation();
REVOKE ALL ON FUNCTION public.operations_capture_ticket_creation() FROM PUBLIC;
