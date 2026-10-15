-- Commit-delivered invalidation only. No ticket/customer details in the signal.
CREATE FUNCTION public.operations_notify_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE r jsonb; org uuid;
BEGIN
  r := CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  IF TG_TABLE_NAME='operator_availability' THEN
    SELECT org_id INTO org FROM operator_shifts WHERE id=(r->>'shift_id')::uuid;
  ELSE org := (r->>'org_id')::uuid;
  END IF;
  IF org IS NOT NULL THEN
    PERFORM pg_notify('arrivio_operations_change',json_build_object('org_id',org)::text);
  END IF;
  RETURN coalesce(NEW,OLD);
END $$;
DO $$ DECLARE tbl text; BEGIN
  FOREACH tbl IN ARRAY ARRAY['operations_config','operations_eligibility','operator_shifts',
    'operator_availability','operations_service_sessions','operations_ticket_events'] LOOP
    EXECUTE format('CREATE TRIGGER operations_live AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.operations_notify_change()',tbl);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.operations_notify_change() FROM PUBLIC;
