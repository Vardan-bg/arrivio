-- Baseline schema snapshot of the live database (generated).
--
-- The pre-2026-10 migrations were not a linear-replayable history (several were
-- hand-authored against the live DB; some objects/mutations existed only on live
-- with no migration). This single baseline replaces them: it is the live public
-- schema + cross-schema bits + reference data, so `supabase db reset` builds a
-- faithful database. New changes append as later migrations.
--
-- Regenerate with: node scripts/local-db-snapshot.mjs

create extension if not exists "pgcrypto";

--
-- PostgreSQL database dump
--


-- Dumped from database version 17.6
-- Dumped by pg_dump version 17.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: pg_database_owner
--




--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: pg_database_owner
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: invitation_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.invitation_status AS ENUM (
    'pending',
    'accepted',
    'expired',
    'revoked'
);


ALTER TYPE public.invitation_status OWNER TO postgres;

--
-- Name: queue_mode; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.queue_mode AS ENUM (
    'queue',
    'booking',
    'attendance'
);


ALTER TYPE public.queue_mode OWNER TO postgres;

--
-- Name: queue_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.queue_status AS ENUM (
    'active',
    'paused',
    'closed'
);


ALTER TYPE public.queue_status OWNER TO postgres;

--
-- Name: ticket_status; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.ticket_status AS ENUM (
    'waiting',
    'called',
    'in_progress',
    'completed',
    'cancelled',
    'no_show'
);


ALTER TYPE public.ticket_status OWNER TO postgres;

--
-- Name: verification_method; Type: TYPE; Schema: public; Owner: postgres
--

CREATE TYPE public.verification_method AS ENUM (
    'none',
    'qr',
    'geolocation',
    'otp'
);


ALTER TYPE public.verification_method OWNER TO postgres;

--
-- Name: add_queue_operator(uuid, uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.add_queue_operator(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  insert into queue_operators (queue_id, operator_id, invited_by)
  values (p_queue_id, p_operator_id, auth.uid())
  on conflict (queue_id, operator_id) do update set status = 'active';
  update profiles set is_operator = true where id = p_operator_id;
  if p_assignment_ids is not null and array_length(p_assignment_ids, 1) > 0 then
    insert into operator_assignments (queue_id, operator_id, assignment_id)
    select p_queue_id, p_operator_id, unnest(p_assignment_ids);
  end if;
end;
$$;


ALTER FUNCTION public.add_queue_operator(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) OWNER TO postgres;

--
-- Name: any_queue_access(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.any_queue_access(q_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select (
    is_queue_owner(q_id)
    or is_admin()
    or is_queue_operator(q_id)
    or exists (
      select 1
      from queue_monitors qm
      join profiles p2 on p2.email = qm.email
      where qm.queue_id = q_id and p2.id = auth.uid()
    )
  );
$$;


ALTER FUNCTION public.any_queue_access(q_id uuid) OWNER TO postgres;

--
-- Name: check_email_exists(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.check_email_exists(p_email text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from profiles where email = p_email);
$$;


ALTER FUNCTION public.check_email_exists(p_email text) OWNER TO postgres;

--
-- Name: check_queue_invitation(text, uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.check_queue_invitation(p_email text, p_queue_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    AS $$
  select exists (
    select 1 from operator_invitations
    where email = p_email
      and queue_id = p_queue_id
      and status = 'pending'
      and expires_at > now()
  ) or exists (
    select 1 from queue_operators qo
    join auth.users u on u.id = qo.operator_id
    where qo.queue_id = p_queue_id
      and qo.status = 'active'
      and lower(u.email) = lower(p_email)
  );
$$;


ALTER FUNCTION public.check_queue_invitation(p_email text, p_queue_id uuid) OWNER TO postgres;

--
-- Name: count_queue_tickets(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.count_queue_tickets(q_id uuid) RETURNS integer
    LANGUAGE sql SECURITY DEFINER
    AS $$
  select count(*)::int from tickets where queue_id = q_id;
$$;


ALTER FUNCTION public.count_queue_tickets(q_id uuid) OWNER TO postgres;

--
-- Name: enforce_queue_activation(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.enforce_queue_activation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.mode = 'booking' and new.status = 'active' then
    if tg_op <> 'INSERT' and old.status is not distinct from new.status then
      return new;
    end if;
    if not exists (
      select 1
      from queue_assignments qa
      where (
        qa.queue_id = new.id
        or (qa.scope = 'org' and new.organization_id is not null and qa.organization_id = new.organization_id)
      )
        and qa.operator_count > 0
    ) then
      raise exception 'queue_needs_staffed_service' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;


ALTER FUNCTION public.enforce_queue_activation() OWNER TO postgres;

--
-- Name: get_assignment_operator_count(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_assignment_operator_count(p_assignment_id uuid) RETURNS integer
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select count(distinct operator_id)::int from operator_assignments where assignment_id = p_assignment_id;
$$;


ALTER FUNCTION public.get_assignment_operator_count(p_assignment_id uuid) OWNER TO postgres;

--
-- Name: get_invitation_by_token(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_invitation_by_token(p_token uuid) RETURNS TABLE(id uuid, queue_id uuid, email text, status public.invitation_status, expires_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select oi.id, oi.queue_id, oi.email, oi.status, oi.expires_at
  from operator_invitations oi
  where oi.token = p_token
    and oi.status = 'pending'
    and oi.expires_at > now();
$$;


ALTER FUNCTION public.get_invitation_by_token(p_token uuid) OWNER TO postgres;

--
-- Name: get_next_ticket_number(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_next_ticket_number(q_id uuid) RETURNS jsonb
    LANGUAGE sql SECURITY DEFINER
    AS $$
  select jsonb_build_object(
    'count', count(*)::int,
    'max_pos', max(position) filter (where status in ('waiting', 'called', 'in_progress'))::int
  ) from tickets where queue_id = q_id;
$$;


ALTER FUNCTION public.get_next_ticket_number(q_id uuid) OWNER TO postgres;

--
-- Name: get_pending_invitations(text); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_pending_invitations(p_email text) RETURNS TABLE(id uuid, queue_id uuid, queue_name text, org_name text, token uuid, invited_by_name text, created_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select
    oi.id,
    oi.queue_id,
    q.name as queue_name,
    org.name as org_name,
    oi.token,
    (p.first_name || ' ' || p.last_name) as invited_by_name,
    oi.created_at
  from operator_invitations oi
  join queues q on q.id = oi.queue_id
  join organizations org on org.id = q.organization_id
  left join profiles p on p.id = oi.invited_by
  where oi.email = p_email
    and oi.status = 'pending'
    and oi.expires_at > now()
  order by oi.created_at desc;
$$;


ALTER FUNCTION public.get_pending_invitations(p_email text) OWNER TO postgres;

--
-- Name: get_queue_operator_count(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.get_queue_operator_count(p_queue_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  return (select count(distinct operator_id) from operator_assignments where queue_id = p_queue_id);
end;
$$;


ALTER FUNCTION public.get_queue_operator_count(p_queue_id uuid) OWNER TO postgres;

--
-- Name: handle_new_profile_subscription(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.handle_new_profile_subscription() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  insert into public.account_subscriptions (owner_id, kind, plan_id)
  values (new.id, 'owner', 'free'),
         (new.id, 'consumer', 'consumer_free')
  on conflict (owner_id, kind) do nothing;
  return new;
end;
$$;


ALTER FUNCTION public.handle_new_profile_subscription() OWNER TO postgres;

--
-- Name: handle_new_queue_owner(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.handle_new_queue_owner() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.is_queue_owner and not exists (select 1 from public.organizations where owner_id = new.id) then
    insert into public.organizations (owner_id, name, status)
    values (
      new.id,
      coalesce(nullif(trim(new.first_name), ''), 'My') || ' organization',
      'draft'
    );
  end if;
  return new;
end;
$$;


ALTER FUNCTION public.handle_new_queue_owner() OWNER TO postgres;

--
-- Name: handle_new_user(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  insert into public.profiles (id, first_name, last_name, email)
  values (
    new.id,
    new.raw_user_meta_data ->> 'first_name',
    new.raw_user_meta_data ->> 'last_name',
    new.email
  );
  return new;
end;
$$;


ALTER FUNCTION public.handle_new_user() OWNER TO postgres;

--
-- Name: is_admin(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false);
$$;


ALTER FUNCTION public.is_admin() OWNER TO postgres;

--
-- Name: is_org_owner(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_org_owner(target_org_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    AS $$
  select exists (
    select 1 from organizations
    where id = target_org_id and owner_id = auth.uid()
  );
$$;


ALTER FUNCTION public.is_org_owner(target_org_id uuid) OWNER TO postgres;

--
-- Name: is_queue_operator(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_queue_operator(target_queue_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from queue_operators
    where queue_id = target_queue_id
      and operator_id = auth.uid()
      and status = 'active'
  );
$$;


ALTER FUNCTION public.is_queue_operator(target_queue_id uuid) OWNER TO postgres;

--
-- Name: is_queue_owner(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_queue_owner(target_queue_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from queues
    where id = target_queue_id and owner_id = auth.uid()
  );
$$;


ALTER FUNCTION public.is_queue_owner(target_queue_id uuid) OWNER TO postgres;

--
-- Name: is_queue_staff(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.is_queue_staff(target_queue_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select is_queue_owner(target_queue_id) or is_queue_operator(target_queue_id);
$$;


ALTER FUNCTION public.is_queue_staff(target_queue_id uuid) OWNER TO postgres;

--
-- Name: notify_attendance_change(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.notify_attendance_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  occurrence_id_value uuid;
  queue_id_value uuid;
begin
  if tg_table_name = 'attendance_occurrences' then
    occurrence_id_value := coalesce(new.id, old.id);
    queue_id_value := coalesce(new.queue_id, old.queue_id);
  elsif tg_table_name = 'attendance_registrations' then
    occurrence_id_value := coalesce(new.occurrence_id, old.occurrence_id);
    select queue_id into queue_id_value from attendance_occurrences where id = occurrence_id_value;
  else
    occurrence_id_value := coalesce(new.occurrence_id, old.occurrence_id);
    select queue_id into queue_id_value from attendance_occurrences where id = occurrence_id_value;
  end if;

  perform pg_notify(
    'arrivio_attendance_change',
    json_build_object(
      'occurrence_id', occurrence_id_value,
      'queue_id', queue_id_value,
      'table', tg_table_name,
      'event', tg_op
    )::text
  );
  return coalesce(new, old);
end;
$$;


ALTER FUNCTION public.notify_attendance_change() OWNER TO postgres;

--
-- Name: notify_slot_offer_change(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.notify_slot_offer_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  qid uuid;
begin
  if tg_op = 'DELETE' then
    qid := old.queue_id;
  else
    qid := new.queue_id;
  end if;
  perform pg_notify(
    'arrivio_ticket_change',
    json_build_object(
      'queue_id', qid,
      'ticket_id', null,
      'event', 'slot_offer'
    )::text
  );
  return coalesce(new, old);
end;
$$;


ALTER FUNCTION public.notify_slot_offer_change() OWNER TO postgres;

--
-- Name: notify_slot_release(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.notify_slot_release() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'DELETE' then
    if old.slot_start is not null and old.status::text in ('waiting', 'called', 'in_progress') then
      insert into slot_releases (queue_id, slot_start, assignment_id)
      values (old.queue_id, old.slot_start, old.assignment_id)
      on conflict (queue_id, slot_start, assignment_id) where processed_at is null do nothing;
      perform pg_notify('arrivio_slot_freed', json_build_object('queue_id', old.queue_id, 'slot_start', old.slot_start)::text);
    end if;
    return old;
  end if;
  if old.slot_start is not null and old.status::text in ('waiting', 'called', 'in_progress')
     and (new.slot_start is distinct from old.slot_start
          or new.status::text not in ('waiting', 'called', 'in_progress')
          or new.assignment_id is distinct from old.assignment_id) then
    insert into slot_releases (queue_id, slot_start, assignment_id)
    values (old.queue_id, old.slot_start, old.assignment_id)
    on conflict (queue_id, slot_start, assignment_id) where processed_at is null do nothing;
    perform pg_notify('arrivio_slot_freed', json_build_object('queue_id', old.queue_id, 'slot_start', old.slot_start)::text);
  end if;
  return new;
end $$;


ALTER FUNCTION public.notify_slot_release() OWNER TO postgres;

--
-- Name: notify_ticket_change(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.notify_ticket_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  qid uuid;
begin
  if tg_op = 'DELETE' then
    qid := old.queue_id;
  else
    qid := new.queue_id;
  end if;
  perform pg_notify(
    'arrivio_ticket_change',
    json_build_object(
      'queue_id', qid,
      'ticket_id', coalesce(new.id, old.id),
      'event', tg_op
    )::text
  );
  return coalesce(new, old);
end;
$$;


ALTER FUNCTION public.notify_ticket_change() OWNER TO postgres;

--
-- Name: owner_can_select_own_queue(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.owner_can_select_own_queue(q_id uuid) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    AS $$
  select exists (
    select 1 from profiles p
    where p.id = auth.uid()
      and p.is_queue_owner
  ) or is_admin() or (
    select exists (
      select 1 from queues q
      where q.id = q_id
        and q.owner_id = auth.uid()
    )
  );
$$;


ALTER FUNCTION public.owner_can_select_own_queue(q_id uuid) OWNER TO postgres;

--
-- Name: protect_orgs_financial_fields(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_orgs_financial_fields() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if (
    new.commission_rate is distinct from old.commission_rate
    or new.flat_fee is distinct from old.flat_fee
    or new.subscription_tier is distinct from old.subscription_tier
    or new.subscription_start is distinct from old.subscription_start
    or new.subscription_end is distinct from old.subscription_end
  ) then
    if current_setting('role', true) in ('authenticated', 'anon') then
      raise exception 'financial fields cannot be changed directly';
    end if;
  end if;
  return new;
end;
$$;


ALTER FUNCTION public.protect_orgs_financial_fields() OWNER TO postgres;

--
-- Name: protect_profiles_role_flags(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.protect_profiles_role_flags() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if (
    new.is_queue_owner is distinct from old.is_queue_owner
    or new.is_operator is distinct from old.is_operator
    or new.is_admin is distinct from old.is_admin
    or new.is_reviewer is distinct from old.is_reviewer
  ) then
    if current_setting('role', true) in ('authenticated', 'anon') then
      raise exception 'role flags cannot be changed directly';
    end if;
  end if;
  return new;
end;
$$;


ALTER FUNCTION public.protect_profiles_role_flags() OWNER TO postgres;

--
-- Name: redeem_invitation(uuid); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.redeem_invitation(p_token uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_invitation operator_invitations%rowtype;
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Must be authenticated to redeem an invitation';
  end if;

  select * into v_invitation
  from operator_invitations
  where token = p_token
    and status = 'pending'
    and expires_at > now()
  for update;

  if not found then
    raise exception 'Invitation not found, already used, or expired';
  end if;

  update operator_invitations
  set status = 'accepted', used_by = v_user_id, used_at = now()
  where id = v_invitation.id;

  insert into queue_operators (queue_id, operator_id, invited_by, status)
  values (v_invitation.queue_id, v_user_id, v_invitation.invited_by, 'active')
  on conflict (queue_id, operator_id) do update set status = 'active';

  update profiles set is_operator = true where id = v_user_id;

  return v_invitation.queue_id;
end;
$$;


ALTER FUNCTION public.redeem_invitation(p_token uuid) OWNER TO postgres;

--
-- Name: set_operator_assignments(uuid, uuid, uuid[]); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.set_operator_assignments(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  delete from operator_assignments
  where queue_id = p_queue_id and operator_id = p_operator_id;
  if p_assignment_ids is not null and array_length(p_assignment_ids, 1) > 0 then
    insert into operator_assignments (queue_id, operator_id, assignment_id)
    select p_queue_id, p_operator_id, unnest(p_assignment_ids);
  end if;
end;
$$;


ALTER FUNCTION public.set_operator_assignments(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) OWNER TO postgres;

--
-- Name: set_updated_at(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.set_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end;
$$;


ALTER FUNCTION public.set_updated_at() OWNER TO postgres;

--
-- Name: sync_assignment_operator_count(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.sync_assignment_operator_count() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'DELETE' then
    update queue_assignments set operator_count = (select count(distinct operator_id) from operator_assignments where assignment_id = old.assignment_id) where id = old.assignment_id;
    return old;
  end if;
  update queue_assignments set operator_count = (select count(distinct operator_id) from operator_assignments where assignment_id = new.assignment_id) where id = new.assignment_id;
  if tg_op = 'UPDATE' and new.assignment_id is distinct from old.assignment_id then
    update queue_assignments set operator_count = (select count(distinct operator_id) from operator_assignments where assignment_id = old.assignment_id) where id = old.assignment_id;
  end if;
  return new;
end $$;


ALTER FUNCTION public.sync_assignment_operator_count() OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: account_subscriptions; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.account_subscriptions (
    owner_id uuid NOT NULL,
    plan_id text DEFAULT 'free'::text NOT NULL,
    commission_rate numeric,
    flat_fee numeric,
    started_at timestamp with time zone,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'owner'::text NOT NULL
);


ALTER TABLE public.account_subscriptions OWNER TO postgres;

--
-- Name: ameria_order_id_seq; Type: SEQUENCE; Schema: public; Owner: postgres
--

CREATE SEQUENCE public.ameria_order_id_seq
    START WITH 4542001
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


ALTER SEQUENCE public.ameria_order_id_seq OWNER TO postgres;

--
-- Name: analytics_snapshots; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.analytics_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    completed_count integer DEFAULT 0 NOT NULL,
    avg_wait_seconds integer,
    max_wait_seconds integer,
    min_wait_seconds integer,
    recorded_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.analytics_snapshots OWNER TO postgres;

--
-- Name: attendance_checkin_events; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.attendance_checkin_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    registration_id uuid NOT NULL,
    occurrence_id uuid NOT NULL,
    actor_id uuid,
    action text NOT NULL,
    method text NOT NULL,
    operation_id text DEFAULT encode(extensions.gen_random_bytes(16), 'hex'::text) NOT NULL,
    occurred_at timestamp with time zone DEFAULT now() NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT attendance_checkin_events_action_valid CHECK ((action = ANY (ARRAY['entry'::text, 'undo'::text, 'no_show'::text]))),
    CONSTRAINT attendance_checkin_events_method_valid CHECK ((method = ANY (ARRAY['qr'::text, 'manual'::text])))
);


ALTER TABLE public.attendance_checkin_events OWNER TO postgres;

--
-- Name: attendance_occurrences; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.attendance_occurrences (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    timezone text DEFAULT 'UTC'::text NOT NULL,
    capacity integer,
    registration_open_at timestamp with time zone,
    registration_close_at timestamp with time zone,
    status text DEFAULT 'active'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attendance_occurrences_capacity_positive CHECK (((capacity IS NULL) OR (capacity > 0))),
    CONSTRAINT attendance_occurrences_registration_range CHECK (((registration_open_at IS NULL) OR (registration_close_at IS NULL) OR (registration_close_at > registration_open_at))),
    CONSTRAINT attendance_occurrences_status_valid CHECK ((status = ANY (ARRAY['active'::text, 'closed'::text, 'cancelled'::text]))),
    CONSTRAINT attendance_occurrences_time_range CHECK ((ends_at > starts_at))
);


ALTER TABLE public.attendance_occurrences OWNER TO postgres;

--
-- Name: attendance_registrations; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.attendance_registrations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    occurrence_id uuid NOT NULL,
    user_id uuid,
    guest_name text,
    guest_email text,
    guest_phone text,
    rsvp_status text DEFAULT 'going'::text NOT NULL,
    attendance_status text DEFAULT 'not_checked_in'::text NOT NULL,
    qr_secret_hash text NOT NULL,
    manage_token_hash text NOT NULL,
    recovery_code_hash text NOT NULL,
    checked_in_at timestamp with time zone,
    checked_out_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    qr_secret_encrypted text,
    recovery_code_encrypted text,
    CONSTRAINT attendance_registrations_attendance_status_valid CHECK ((attendance_status = ANY (ARRAY['not_checked_in'::text, 'checked_in'::text, 'checked_out'::text, 'no_show'::text]))),
    CONSTRAINT attendance_registrations_rsvp_status_valid CHECK ((rsvp_status = ANY (ARRAY['going'::text, 'maybe'::text, 'declined'::text, 'waitlisted'::text, 'cancelled'::text])))
);


ALTER TABLE public.attendance_registrations OWNER TO postgres;

--
-- Name: categories; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.categories (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    parent_id uuid,
    name text NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.categories OWNER TO postgres;

--
-- Name: clients; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.clients (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    phone text,
    email text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.clients OWNER TO postgres;

--
-- Name: device_tokens; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.device_tokens (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    token text NOT NULL,
    platform text DEFAULT 'android'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT device_tokens_platform_check CHECK ((platform = ANY (ARRAY['android'::text, 'ios'::text, 'web'::text])))
);


ALTER TABLE public.device_tokens OWNER TO postgres;

--
-- Name: notifications; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    ticket_id uuid,
    type text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    content text,
    sent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    title text,
    channel text DEFAULT 'push'::text NOT NULL,
    sent_error text,
    dispatched_at timestamp with time zone,
    dedupe_key text,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    CONSTRAINT notifications_channel_check CHECK ((channel = ANY (ARRAY['push'::text, 'sms'::text, 'whatsapp'::text, 'email'::text]))),
    CONSTRAINT notifications_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'sent'::text, 'failed'::text, 'skipped'::text])))
);


ALTER TABLE public.notifications OWNER TO postgres;

--
-- Name: operator_assignments; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.operator_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid,
    operator_id uuid NOT NULL,
    assignment_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY public.operator_assignments REPLICA IDENTITY FULL;


ALTER TABLE public.operator_assignments OWNER TO postgres;

--
-- Name: operator_invitations; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.operator_invitations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    email text NOT NULL,
    token uuid DEFAULT gen_random_uuid() NOT NULL,
    invited_by uuid NOT NULL,
    status public.invitation_status DEFAULT 'pending'::public.invitation_status NOT NULL,
    used_by uuid,
    expires_at timestamp with time zone DEFAULT (now() + '7 days'::interval) NOT NULL,
    used_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    metadata jsonb DEFAULT '{}'::jsonb
);


ALTER TABLE public.operator_invitations OWNER TO postgres;

--
-- Name: organizations; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.organizations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    address text,
    logo_svg text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    subscription_tier text DEFAULT 'free'::text NOT NULL,
    subscription_start timestamp with time zone,
    subscription_end timestamp with time zone,
    commission_rate numeric(5,4) DEFAULT 0.0300,
    flat_fee numeric(10,2) DEFAULT 0.50,
    status text DEFAULT 'draft'::text NOT NULL,
    submitted_at timestamp with time zone,
    reviewed_at timestamp with time zone,
    review_note text,
    category text,
    country text,
    country_code text,
    city text,
    state_region text,
    postcode text,
    latitude double precision,
    longitude double precision,
    contact_email text,
    contact_phone text,
    website text,
    registration_id text,
    CONSTRAINT organizations_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'confirmed'::text, 'rejected'::text])))
);


ALTER TABLE public.organizations OWNER TO postgres;

--
-- Name: payment_intents; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.payment_intents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    queue_id uuid,
    assignment_id uuid,
    slot_start timestamp with time zone,
    slot_end timestamp with time zone,
    platform text DEFAULT 'web'::text NOT NULL,
    amount numeric(10,2) NOT NULL,
    currency text DEFAULT 'AMD'::text NOT NULL,
    order_id bigint NOT NULL,
    payment_id text,
    status text DEFAULT 'pending'::text NOT NULL,
    ticket_id uuid,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    org_id uuid,
    plan_id text,
    subscription_kind text,
    CONSTRAINT payment_intents_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT payment_intents_kind_check CHECK ((((queue_id IS NOT NULL) AND (org_id IS NULL) AND (plan_id IS NULL)) OR ((queue_id IS NULL) AND (org_id IS NOT NULL) AND (plan_id IS NOT NULL)) OR ((queue_id IS NULL) AND (org_id IS NULL) AND (plan_id IS NOT NULL)))),
    CONSTRAINT payment_intents_platform_check CHECK ((platform = ANY (ARRAY['web'::text, 'native'::text]))),
    CONSTRAINT payment_intents_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'completed'::text, 'failed'::text]))),
    CONSTRAINT payment_intents_subscription_kind_check CHECK (((subscription_kind IS NULL) OR (subscription_kind = ANY (ARRAY['owner'::text, 'consumer'::text]))))
);


ALTER TABLE public.payment_intents OWNER TO postgres;

--
-- Name: payouts; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.payouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid NOT NULL,
    period_start timestamp with time zone NOT NULL,
    period_end timestamp with time zone NOT NULL,
    total_tickets integer DEFAULT 0 NOT NULL,
    total_revenue numeric(10,2) DEFAULT 0 NOT NULL,
    total_commission numeric(10,2) DEFAULT 0 NOT NULL,
    net_payout numeric(10,2) DEFAULT 0 NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT payouts_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'processing'::text, 'paid'::text, 'failed'::text])))
);


ALTER TABLE public.payouts OWNER TO postgres;

--
-- Name: profiles; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    first_name text,
    last_name text,
    phone text,
    avatar_url text,
    locale text DEFAULT 'en'::text NOT NULL,
    is_queue_owner boolean DEFAULT false NOT NULL,
    is_operator boolean DEFAULT false NOT NULL,
    is_admin boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    email text,
    is_reviewer boolean DEFAULT false NOT NULL
);


ALTER TABLE public.profiles OWNER TO postgres;

--
-- Name: queue_assignments; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.queue_assignments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid,
    parent_id uuid,
    name text NOT NULL,
    description text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    scope text DEFAULT 'queue'::text NOT NULL,
    organization_id uuid,
    operator_count integer DEFAULT 0 NOT NULL,
    CONSTRAINT queue_assignments_scope_check CHECK ((((scope = 'queue'::text) AND (queue_id IS NOT NULL) AND (organization_id IS NULL)) OR ((scope = 'org'::text) AND (queue_id IS NULL) AND (organization_id IS NOT NULL))))
);


ALTER TABLE public.queue_assignments OWNER TO postgres;

--
-- Name: queue_monitors; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.queue_monitors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    email text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


ALTER TABLE public.queue_monitors OWNER TO postgres;

--
-- Name: queue_operators; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.queue_operators (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    operator_id uuid NOT NULL,
    invited_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'active'::text NOT NULL
);


ALTER TABLE public.queue_operators OWNER TO postgres;

--
-- Name: queues; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.queues (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    organization_id uuid,
    owner_id uuid NOT NULL,
    name text NOT NULL,
    description text,
    mode public.queue_mode NOT NULL,
    status public.queue_status DEFAULT 'active'::public.queue_status NOT NULL,
    capacity integer,
    verification_method public.verification_method DEFAULT 'none'::public.verification_method NOT NULL,
    country text,
    city text,
    address text,
    latitude double precision,
    longitude double precision,
    working_hours jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    postcode text,
    state_region text,
    category text DEFAULT 'other'::text NOT NULL,
    country_code text,
    monitor_theme text DEFAULT 'auto'::text NOT NULL,
    monitor_sound text DEFAULT 'notification-announcement'::text NOT NULL,
    slot_duration integer,
    is_paid boolean DEFAULT false NOT NULL,
    ticket_price numeric(10,2),
    currency text DEFAULT 'USD'::text NOT NULL,
    visibility text DEFAULT 'listed'::text NOT NULL,
    timezone text DEFAULT 'UTC'::text NOT NULL,
    calendar_horizon text DEFAULT 'month'::text NOT NULL,
    cover_image_url text,
    featured_until timestamp with time zone,
    CONSTRAINT queues_calendar_horizon_check CHECK ((calendar_horizon = ANY (ARRAY['month'::text, 'quarter'::text, 'year'::text]))),
    CONSTRAINT queues_capacity_positive CHECK (((capacity IS NULL) OR (capacity > 0))),
    CONSTRAINT queues_listed_requires_org CHECK (((visibility <> 'listed'::text) OR (organization_id IS NOT NULL))),
    CONSTRAINT queues_price_check CHECK ((((is_paid = false) AND (ticket_price IS NULL)) OR ((is_paid = true) AND (ticket_price IS NOT NULL) AND (ticket_price > (0)::numeric)))),
    CONSTRAINT queues_visibility_check CHECK ((visibility = ANY (ARRAY['listed'::text, 'unlisted'::text])))
);


ALTER TABLE public.queues OWNER TO postgres;

--
-- Name: COLUMN queues.cover_image_url; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public.queues.cover_image_url IS 'Public URL of the queue/event cover image (storage bucket queue-covers).';


--
-- Name: COLUMN queues.featured_until; Type: COMMENT; Schema: public; Owner: postgres
--

COMMENT ON COLUMN public.queues.featured_until IS 'Reserved for future paid/premium featured placement in discovery feeds. NULL = not featured. NOTHING writes this yet; the events feed orders by it so activation needs no schema change (see DISCOVERY_PLAN.md section 10, TASKS.md section L).';


--
-- Name: slot_offers; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.slot_offers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    watch_id uuid NOT NULL,
    user_id uuid NOT NULL,
    slot_start timestamp with time zone NOT NULL,
    slot_end timestamp with time zone,
    status text DEFAULT 'pending'::text NOT NULL,
    auto boolean DEFAULT false NOT NULL,
    offered_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    assignment_id uuid,
    last_notified_at timestamp with time zone,
    CONSTRAINT slot_offers_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'claimed'::text, 'declined'::text, 'expired'::text])))
);


ALTER TABLE public.slot_offers OWNER TO postgres;

--
-- Name: slot_releases; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.slot_releases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    slot_start timestamp with time zone NOT NULL,
    processed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    assignment_id uuid
);


ALTER TABLE public.slot_releases OWNER TO postgres;

--
-- Name: slot_watches; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.slot_watches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    user_id uuid NOT NULL,
    range_start timestamp with time zone NOT NULL,
    range_end timestamp with time zone NOT NULL,
    auto_apply boolean DEFAULT false NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    assignment_id uuid,
    fulfilled_at timestamp with time zone,
    missed_at timestamp with time zone,
    armed_at timestamp with time zone DEFAULT now() NOT NULL,
    re_alert boolean DEFAULT false NOT NULL,
    CONSTRAINT slot_watches_range CHECK ((range_end > range_start))
);


ALTER TABLE public.slot_watches OWNER TO postgres;

--
-- Name: subscription_plans; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.subscription_plans (
    id text NOT NULL,
    name text NOT NULL,
    description text,
    price_monthly numeric(10,2) NOT NULL,
    commission_rate numeric(5,4),
    flat_fee numeric(10,2),
    max_queues integer,
    features jsonb DEFAULT '[]'::jsonb NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    kind text DEFAULT 'owner'::text NOT NULL,
    feature_list jsonb DEFAULT '[]'::jsonb NOT NULL
);


ALTER TABLE public.subscription_plans OWNER TO postgres;

--
-- Name: tickets; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.tickets (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    queue_id uuid NOT NULL,
    user_id uuid NOT NULL,
    category_id uuid,
    status public.ticket_status DEFAULT 'waiting'::public.ticket_status NOT NULL,
    "position" integer,
    slot_start timestamp with time zone,
    slot_end timestamp with time zone,
    checked_in_at timestamp with time zone,
    verification_method public.verification_method DEFAULT 'none'::public.verification_method NOT NULL,
    confirmation_code text,
    booking_time timestamp with time zone DEFAULT now() NOT NULL,
    service_start_time timestamp with time zone,
    completion_time timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    ticket_number text,
    assignment_id uuid,
    check_in_deadline timestamp with time zone,
    payment_status text DEFAULT 'pending'::text NOT NULL,
    payment_id text,
    amount_paid numeric(10,2),
    platform_fee numeric(10,2),
    org_payout numeric(10,2),
    currency text,
    client_id uuid,
    client_paid boolean,
    CONSTRAINT tickets_payment_status_check CHECK ((payment_status = ANY (ARRAY['pending'::text, 'paid'::text, 'refunded'::text, 'failed'::text]))),
    CONSTRAINT tickets_slot_range CHECK (((slot_start IS NULL) OR (slot_end IS NULL) OR (slot_end > slot_start)))
);

ALTER TABLE ONLY public.tickets REPLICA IDENTITY FULL;


ALTER TABLE public.tickets OWNER TO postgres;

--
-- Name: account_subscriptions account_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.account_subscriptions
    ADD CONSTRAINT account_subscriptions_pkey PRIMARY KEY (owner_id, kind);


--
-- Name: analytics_snapshots analytics_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.analytics_snapshots
    ADD CONSTRAINT analytics_snapshots_pkey PRIMARY KEY (id);


--
-- Name: attendance_checkin_events attendance_checkin_events_operation_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_checkin_events
    ADD CONSTRAINT attendance_checkin_events_operation_id_key UNIQUE (operation_id);


--
-- Name: attendance_checkin_events attendance_checkin_events_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_checkin_events
    ADD CONSTRAINT attendance_checkin_events_pkey PRIMARY KEY (id);


--
-- Name: attendance_occurrences attendance_occurrences_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_occurrences
    ADD CONSTRAINT attendance_occurrences_pkey PRIMARY KEY (id);


--
-- Name: attendance_registrations attendance_registrations_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_registrations
    ADD CONSTRAINT attendance_registrations_pkey PRIMARY KEY (id);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);


--
-- Name: clients clients_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.clients
    ADD CONSTRAINT clients_pkey PRIMARY KEY (id);


--
-- Name: device_tokens device_tokens_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_pkey PRIMARY KEY (id);


--
-- Name: device_tokens device_tokens_token_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_token_key UNIQUE (token);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: operator_assignments operator_assignments_operator_id_assignment_id_queue_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_assignments
    ADD CONSTRAINT operator_assignments_operator_id_assignment_id_queue_id_key UNIQUE (operator_id, assignment_id, queue_id);


--
-- Name: operator_assignments operator_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_assignments
    ADD CONSTRAINT operator_assignments_pkey PRIMARY KEY (id);


--
-- Name: operator_invitations operator_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_invitations
    ADD CONSTRAINT operator_invitations_pkey PRIMARY KEY (id);


--
-- Name: operator_invitations operator_invitations_token_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_invitations
    ADD CONSTRAINT operator_invitations_token_key UNIQUE (token);


--
-- Name: organizations organizations_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_pkey PRIMARY KEY (id);


--
-- Name: payment_intents payment_intents_order_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_order_id_key UNIQUE (order_id);


--
-- Name: payment_intents payment_intents_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_pkey PRIMARY KEY (id);


--
-- Name: payouts payouts_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payouts
    ADD CONSTRAINT payouts_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: queue_assignments queue_assignments_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_assignments
    ADD CONSTRAINT queue_assignments_pkey PRIMARY KEY (id);


--
-- Name: queue_monitors queue_monitors_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_monitors
    ADD CONSTRAINT queue_monitors_pkey PRIMARY KEY (id);


--
-- Name: queue_monitors queue_monitors_queue_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_monitors
    ADD CONSTRAINT queue_monitors_queue_id_key UNIQUE (queue_id);


--
-- Name: queue_operators queue_operators_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_operators
    ADD CONSTRAINT queue_operators_pkey PRIMARY KEY (id);


--
-- Name: queue_operators queue_operators_queue_id_operator_id_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_operators
    ADD CONSTRAINT queue_operators_queue_id_operator_id_key UNIQUE (queue_id, operator_id);


--
-- Name: queues queues_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queues
    ADD CONSTRAINT queues_pkey PRIMARY KEY (id);


--
-- Name: slot_offers slot_offers_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_offers
    ADD CONSTRAINT slot_offers_pkey PRIMARY KEY (id);


--
-- Name: slot_releases slot_releases_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_releases
    ADD CONSTRAINT slot_releases_pkey PRIMARY KEY (id);


--
-- Name: slot_watches slot_watches_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_watches
    ADD CONSTRAINT slot_watches_pkey PRIMARY KEY (id);


--
-- Name: subscription_plans subscription_plans_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.subscription_plans
    ADD CONSTRAINT subscription_plans_pkey PRIMARY KEY (id);


--
-- Name: tickets tickets_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_pkey PRIMARY KEY (id);


--
-- Name: analytics_snapshots_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX analytics_snapshots_queue_id_idx ON public.analytics_snapshots USING btree (queue_id);


--
-- Name: analytics_snapshots_recorded_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX analytics_snapshots_recorded_at_idx ON public.analytics_snapshots USING btree (recorded_at);


--
-- Name: attendance_checkin_events_actor_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_checkin_events_actor_idx ON public.attendance_checkin_events USING btree (actor_id);


--
-- Name: attendance_checkin_events_occurrence_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_checkin_events_occurrence_idx ON public.attendance_checkin_events USING btree (occurrence_id, occurred_at);


--
-- Name: attendance_checkin_events_registration_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_checkin_events_registration_idx ON public.attendance_checkin_events USING btree (registration_id);


--
-- Name: attendance_occurrences_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_occurrences_queue_id_idx ON public.attendance_occurrences USING btree (queue_id);


--
-- Name: attendance_occurrences_queue_starts_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_occurrences_queue_starts_idx ON public.attendance_occurrences USING btree (queue_id, starts_at);


--
-- Name: attendance_occurrences_starts_at_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_occurrences_starts_at_idx ON public.attendance_occurrences USING btree (starts_at);


--
-- Name: attendance_occurrences_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_occurrences_status_idx ON public.attendance_occurrences USING btree (status);


--
-- Name: attendance_registrations_active_guest_email_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX attendance_registrations_active_guest_email_uidx ON public.attendance_registrations USING btree (occurrence_id, lower(btrim(guest_email))) WHERE ((user_id IS NULL) AND (guest_email IS NOT NULL) AND (rsvp_status = ANY (ARRAY['going'::text, 'maybe'::text, 'waitlisted'::text])));


--
-- Name: attendance_registrations_active_user_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX attendance_registrations_active_user_uidx ON public.attendance_registrations USING btree (occurrence_id, user_id) WHERE ((user_id IS NOT NULL) AND (rsvp_status = ANY (ARRAY['going'::text, 'maybe'::text, 'waitlisted'::text])));


--
-- Name: attendance_registrations_occurrence_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_registrations_occurrence_idx ON public.attendance_registrations USING btree (occurrence_id);


--
-- Name: attendance_registrations_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_registrations_status_idx ON public.attendance_registrations USING btree (occurrence_id, rsvp_status);


--
-- Name: attendance_registrations_user_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX attendance_registrations_user_idx ON public.attendance_registrations USING btree (user_id);


--
-- Name: categories_parent_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX categories_parent_id_idx ON public.categories USING btree (parent_id);


--
-- Name: categories_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX categories_queue_id_idx ON public.categories USING btree (queue_id);


--
-- Name: clients_owner_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX clients_owner_idx ON public.clients USING btree (owner_id);


--
-- Name: device_tokens_user_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX device_tokens_user_id_idx ON public.device_tokens USING btree (user_id);


--
-- Name: notifications_dedupe_key_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX notifications_dedupe_key_uidx ON public.notifications USING btree (dedupe_key);


--
-- Name: notifications_pending_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX notifications_pending_idx ON public.notifications USING btree (created_at) WHERE (status = 'pending'::text);


--
-- Name: notifications_ticket_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX notifications_ticket_id_idx ON public.notifications USING btree (ticket_id);


--
-- Name: notifications_user_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX notifications_user_id_idx ON public.notifications USING btree (user_id);


--
-- Name: operator_assignments_assignment_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX operator_assignments_assignment_id_idx ON public.operator_assignments USING btree (assignment_id);


--
-- Name: operator_assignments_operator_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX operator_assignments_operator_id_idx ON public.operator_assignments USING btree (operator_id);


--
-- Name: operator_assignments_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX operator_assignments_queue_id_idx ON public.operator_assignments USING btree (queue_id);


--
-- Name: operator_invitations_email_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX operator_invitations_email_idx ON public.operator_invitations USING btree (email);


--
-- Name: operator_invitations_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX operator_invitations_queue_id_idx ON public.operator_invitations USING btree (queue_id);


--
-- Name: organizations_category_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX organizations_category_idx ON public.organizations USING btree (category) WHERE (status = 'confirmed'::text);


--
-- Name: organizations_owner_id_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX organizations_owner_id_uidx ON public.organizations USING btree (owner_id);


--
-- Name: payment_intents_org_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX payment_intents_org_id_idx ON public.payment_intents USING btree (org_id);


--
-- Name: payment_intents_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX payment_intents_queue_id_idx ON public.payment_intents USING btree (queue_id);


--
-- Name: payment_intents_user_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX payment_intents_user_id_idx ON public.payment_intents USING btree (user_id);


--
-- Name: queue_assignments_parent_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queue_assignments_parent_id_idx ON public.queue_assignments USING btree (parent_id);


--
-- Name: queue_assignments_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queue_assignments_queue_id_idx ON public.queue_assignments USING btree (queue_id);


--
-- Name: queue_operators_operator_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queue_operators_operator_id_idx ON public.queue_operators USING btree (operator_id);


--
-- Name: queue_operators_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queue_operators_queue_id_idx ON public.queue_operators USING btree (queue_id);


--
-- Name: queues_category_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queues_category_idx ON public.queues USING btree (category);


--
-- Name: queues_country_city_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queues_country_city_idx ON public.queues USING btree (country, city);


--
-- Name: queues_organization_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queues_organization_id_idx ON public.queues USING btree (organization_id);


--
-- Name: queues_owner_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queues_owner_id_idx ON public.queues USING btree (owner_id);


--
-- Name: queues_postcode_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queues_postcode_idx ON public.queues USING btree (postcode);


--
-- Name: queues_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX queues_status_idx ON public.queues USING btree (status);


--
-- Name: slot_offers_pending_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX slot_offers_pending_uidx ON public.slot_offers USING btree (queue_id, slot_start, assignment_id) NULLS NOT DISTINCT WHERE (status = 'pending'::text);


--
-- Name: slot_offers_repush_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX slot_offers_repush_idx ON public.slot_offers USING btree (last_notified_at) WHERE (status = 'pending'::text);


--
-- Name: slot_offers_user_pending_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX slot_offers_user_pending_idx ON public.slot_offers USING btree (user_id, expires_at) WHERE (status = 'pending'::text);


--
-- Name: slot_offers_watch_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX slot_offers_watch_idx ON public.slot_offers USING btree (watch_id);


--
-- Name: slot_releases_pending_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX slot_releases_pending_idx ON public.slot_releases USING btree (created_at) WHERE (processed_at IS NULL);


--
-- Name: slot_releases_queue_pending_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX slot_releases_queue_pending_idx ON public.slot_releases USING btree (queue_id, created_at) WHERE (processed_at IS NULL);


--
-- Name: slot_releases_unprocessed_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX slot_releases_unprocessed_uidx ON public.slot_releases USING btree (queue_id, slot_start, assignment_id) NULLS NOT DISTINCT WHERE (processed_at IS NULL);


--
-- Name: slot_watches_active_uidx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE UNIQUE INDEX slot_watches_active_uidx ON public.slot_watches USING btree (queue_id, user_id, assignment_id) NULLS NOT DISTINCT WHERE active;


--
-- Name: slot_watches_queue_active_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX slot_watches_queue_active_idx ON public.slot_watches USING btree (queue_id, created_at) WHERE active;


--
-- Name: slot_watches_service_fifo_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX slot_watches_service_fifo_idx ON public.slot_watches USING btree (queue_id, assignment_id, armed_at) WHERE active;


--
-- Name: tickets_active_assignment_slot_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tickets_active_assignment_slot_idx ON public.tickets USING btree (queue_id, assignment_id, slot_start) WHERE (status = ANY (ARRAY['waiting'::public.ticket_status, 'called'::public.ticket_status, 'in_progress'::public.ticket_status]));


--
-- Name: tickets_active_client_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tickets_active_client_idx ON public.tickets USING btree (queue_id, user_id, client_id) WHERE (status = ANY (ARRAY['waiting'::public.ticket_status, 'called'::public.ticket_status, 'in_progress'::public.ticket_status]));


--
-- Name: tickets_category_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tickets_category_id_idx ON public.tickets USING btree (category_id);


--
-- Name: tickets_queue_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tickets_queue_id_idx ON public.tickets USING btree (queue_id);


--
-- Name: tickets_queue_position_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tickets_queue_position_idx ON public.tickets USING btree (queue_id, "position");


--
-- Name: tickets_queue_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tickets_queue_status_idx ON public.tickets USING btree (queue_id, status);


--
-- Name: tickets_status_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tickets_status_idx ON public.tickets USING btree (status);


--
-- Name: tickets_user_id_idx; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX tickets_user_id_idx ON public.tickets USING btree (user_id);


--
-- Name: account_subscriptions account_subscriptions_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER account_subscriptions_set_updated_at BEFORE UPDATE ON public.account_subscriptions FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: attendance_checkin_events attendance_checkin_events_notify; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER attendance_checkin_events_notify AFTER INSERT ON public.attendance_checkin_events FOR EACH ROW EXECUTE FUNCTION public.notify_attendance_change();


--
-- Name: attendance_occurrences attendance_occurrences_notify; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER attendance_occurrences_notify AFTER INSERT OR DELETE OR UPDATE ON public.attendance_occurrences FOR EACH ROW EXECUTE FUNCTION public.notify_attendance_change();


--
-- Name: attendance_occurrences attendance_occurrences_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER attendance_occurrences_set_updated_at BEFORE UPDATE ON public.attendance_occurrences FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: attendance_registrations attendance_registrations_notify; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER attendance_registrations_notify AFTER INSERT OR DELETE OR UPDATE ON public.attendance_registrations FOR EACH ROW EXECUTE FUNCTION public.notify_attendance_change();


--
-- Name: attendance_registrations attendance_registrations_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER attendance_registrations_set_updated_at BEFORE UPDATE ON public.attendance_registrations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: categories categories_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER categories_set_updated_at BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: operator_assignments operator_assignments_sync_count; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER operator_assignments_sync_count AFTER INSERT OR DELETE OR UPDATE ON public.operator_assignments FOR EACH ROW EXECUTE FUNCTION public.sync_assignment_operator_count();


--
-- Name: organizations organizations_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER organizations_set_updated_at BEFORE UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: organizations orgs_protect_financial_fields; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER orgs_protect_financial_fields BEFORE UPDATE ON public.organizations FOR EACH ROW EXECUTE FUNCTION public.protect_orgs_financial_fields();


--
-- Name: payment_intents payment_intents_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER payment_intents_set_updated_at BEFORE UPDATE ON public.payment_intents FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: profiles profiles_create_org; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER profiles_create_org AFTER INSERT OR UPDATE OF is_queue_owner ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.handle_new_queue_owner();


--
-- Name: profiles profiles_create_subscription; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER profiles_create_subscription AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.handle_new_profile_subscription();


--
-- Name: profiles profiles_protect_role_flags; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER profiles_protect_role_flags BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.protect_profiles_role_flags();


--
-- Name: profiles profiles_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER profiles_set_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: queue_assignments queue_assignments_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER queue_assignments_set_updated_at BEFORE UPDATE ON public.queue_assignments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: queue_monitors queue_monitors_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER queue_monitors_set_updated_at BEFORE UPDATE ON public.queue_monitors FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: queues queues_enforce_activation; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER queues_enforce_activation BEFORE INSERT OR UPDATE ON public.queues FOR EACH ROW EXECUTE FUNCTION public.enforce_queue_activation();


--
-- Name: queues queues_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER queues_set_updated_at BEFORE UPDATE ON public.queues FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: slot_offers slot_offers_notify; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER slot_offers_notify AFTER INSERT OR DELETE OR UPDATE OF status ON public.slot_offers FOR EACH ROW EXECUTE FUNCTION public.notify_slot_offer_change();


--
-- Name: tickets tickets_notify; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER tickets_notify AFTER INSERT OR DELETE OR UPDATE ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.notify_ticket_change();


--
-- Name: tickets tickets_release_slot; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER tickets_release_slot AFTER DELETE OR UPDATE ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.notify_slot_release();


--
-- Name: tickets tickets_set_updated_at; Type: TRIGGER; Schema: public; Owner: postgres
--

CREATE TRIGGER tickets_set_updated_at BEFORE UPDATE ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


--
-- Name: account_subscriptions account_subscriptions_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.account_subscriptions
    ADD CONSTRAINT account_subscriptions_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: analytics_snapshots analytics_snapshots_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.analytics_snapshots
    ADD CONSTRAINT analytics_snapshots_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: attendance_checkin_events attendance_checkin_events_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_checkin_events
    ADD CONSTRAINT attendance_checkin_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: attendance_checkin_events attendance_checkin_events_occurrence_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_checkin_events
    ADD CONSTRAINT attendance_checkin_events_occurrence_id_fkey FOREIGN KEY (occurrence_id) REFERENCES public.attendance_occurrences(id) ON DELETE CASCADE;


--
-- Name: attendance_checkin_events attendance_checkin_events_registration_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_checkin_events
    ADD CONSTRAINT attendance_checkin_events_registration_id_fkey FOREIGN KEY (registration_id) REFERENCES public.attendance_registrations(id) ON DELETE CASCADE;


--
-- Name: attendance_occurrences attendance_occurrences_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_occurrences
    ADD CONSTRAINT attendance_occurrences_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: attendance_registrations attendance_registrations_occurrence_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_registrations
    ADD CONSTRAINT attendance_registrations_occurrence_id_fkey FOREIGN KEY (occurrence_id) REFERENCES public.attendance_occurrences(id) ON DELETE CASCADE;


--
-- Name: attendance_registrations attendance_registrations_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.attendance_registrations
    ADD CONSTRAINT attendance_registrations_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: categories categories_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.categories(id) ON DELETE SET NULL;


--
-- Name: categories categories_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: clients clients_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.clients
    ADD CONSTRAINT clients_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: device_tokens device_tokens_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.device_tokens
    ADD CONSTRAINT device_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.tickets(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: operator_assignments operator_assignments_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_assignments
    ADD CONSTRAINT operator_assignments_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.queue_assignments(id) ON DELETE CASCADE;


--
-- Name: operator_assignments operator_assignments_operator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_assignments
    ADD CONSTRAINT operator_assignments_operator_id_fkey FOREIGN KEY (operator_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: operator_assignments operator_assignments_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_assignments
    ADD CONSTRAINT operator_assignments_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: operator_invitations operator_invitations_invited_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_invitations
    ADD CONSTRAINT operator_invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: operator_invitations operator_invitations_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_invitations
    ADD CONSTRAINT operator_invitations_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: operator_invitations operator_invitations_used_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.operator_invitations
    ADD CONSTRAINT operator_invitations_used_by_fkey FOREIGN KEY (used_by) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: organizations organizations_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.organizations
    ADD CONSTRAINT organizations_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: payment_intents payment_intents_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.queue_assignments(id) ON DELETE SET NULL;


--
-- Name: payment_intents payment_intents_org_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE;


--
-- Name: payment_intents payment_intents_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: payment_intents payment_intents_ticket_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_ticket_id_fkey FOREIGN KEY (ticket_id) REFERENCES public.tickets(id) ON DELETE SET NULL;


--
-- Name: payment_intents payment_intents_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: payouts payouts_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.payouts
    ADD CONSTRAINT payouts_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id);


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: queue_assignments queue_assignments_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_assignments
    ADD CONSTRAINT queue_assignments_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id);


--
-- Name: queue_assignments queue_assignments_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_assignments
    ADD CONSTRAINT queue_assignments_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.queue_assignments(id) ON DELETE CASCADE;


--
-- Name: queue_assignments queue_assignments_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_assignments
    ADD CONSTRAINT queue_assignments_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: queue_monitors queue_monitors_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_monitors
    ADD CONSTRAINT queue_monitors_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: queue_operators queue_operators_invited_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_operators
    ADD CONSTRAINT queue_operators_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES public.profiles(id) ON DELETE SET NULL;


--
-- Name: queue_operators queue_operators_operator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_operators
    ADD CONSTRAINT queue_operators_operator_id_fkey FOREIGN KEY (operator_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: queue_operators queue_operators_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queue_operators
    ADD CONSTRAINT queue_operators_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: queues queues_organization_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queues
    ADD CONSTRAINT queues_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE SET NULL;


--
-- Name: queues queues_owner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.queues
    ADD CONSTRAINT queues_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: slot_offers slot_offers_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_offers
    ADD CONSTRAINT slot_offers_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.queue_assignments(id) ON DELETE CASCADE;


--
-- Name: slot_offers slot_offers_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_offers
    ADD CONSTRAINT slot_offers_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: slot_offers slot_offers_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_offers
    ADD CONSTRAINT slot_offers_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: slot_offers slot_offers_watch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_offers
    ADD CONSTRAINT slot_offers_watch_id_fkey FOREIGN KEY (watch_id) REFERENCES public.slot_watches(id) ON DELETE CASCADE;


--
-- Name: slot_releases slot_releases_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_releases
    ADD CONSTRAINT slot_releases_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.queue_assignments(id) ON DELETE CASCADE;


--
-- Name: slot_releases slot_releases_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_releases
    ADD CONSTRAINT slot_releases_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: slot_watches slot_watches_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_watches
    ADD CONSTRAINT slot_watches_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.queue_assignments(id) ON DELETE CASCADE;


--
-- Name: slot_watches slot_watches_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_watches
    ADD CONSTRAINT slot_watches_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: slot_watches slot_watches_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.slot_watches
    ADD CONSTRAINT slot_watches_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: tickets tickets_assignment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_assignment_id_fkey FOREIGN KEY (assignment_id) REFERENCES public.queue_assignments(id) ON DELETE SET NULL;


--
-- Name: tickets tickets_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE SET NULL;


--
-- Name: tickets tickets_client_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_client_id_fkey FOREIGN KEY (client_id) REFERENCES public.clients(id) ON DELETE SET NULL;


--
-- Name: tickets tickets_queue_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_queue_id_fkey FOREIGN KEY (queue_id) REFERENCES public.queues(id) ON DELETE CASCADE;


--
-- Name: tickets tickets_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.tickets
    ADD CONSTRAINT tickets_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: account_subscriptions; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.account_subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: analytics_snapshots; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.analytics_snapshots ENABLE ROW LEVEL SECURITY;

--
-- Name: analytics_snapshots analytics_snapshots_select_staff; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY analytics_snapshots_select_staff ON public.analytics_snapshots FOR SELECT USING ((public.is_queue_staff(queue_id) OR public.is_admin()));


--
-- Name: attendance_checkin_events; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.attendance_checkin_events ENABLE ROW LEVEL SECURITY;

--
-- Name: attendance_occurrences; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.attendance_occurrences ENABLE ROW LEVEL SECURITY;

--
-- Name: attendance_registrations; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.attendance_registrations ENABLE ROW LEVEL SECURITY;

--
-- Name: categories; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;

--
-- Name: categories categories_delete_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY categories_delete_owner ON public.categories FOR DELETE USING ((public.is_queue_owner(queue_id) OR public.is_admin()));


--
-- Name: categories categories_insert_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY categories_insert_owner ON public.categories FOR INSERT WITH CHECK (public.is_queue_owner(queue_id));


--
-- Name: categories categories_select_visible; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY categories_select_visible ON public.categories FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.queues q
  WHERE ((q.id = categories.queue_id) AND ((q.status = 'active'::public.queue_status) OR public.is_queue_staff(q.id) OR public.is_admin())))));


--
-- Name: categories categories_update_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY categories_update_owner ON public.categories FOR UPDATE USING ((public.is_queue_owner(queue_id) OR public.is_admin())) WITH CHECK ((public.is_queue_owner(queue_id) OR public.is_admin()));


--
-- Name: clients; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;

--
-- Name: device_tokens; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.device_tokens ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

--
-- Name: notifications notifications_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY notifications_select_own ON public.notifications FOR SELECT USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_admin()));


--
-- Name: operator_assignments; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.operator_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: operator_assignments operator_assignments_delete; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY operator_assignments_delete ON public.operator_assignments FOR DELETE USING ((public.is_queue_owner(queue_id) OR public.is_admin() OR ((queue_id IS NULL) AND (EXISTS ( SELECT 1
   FROM public.queue_assignments qa
  WHERE ((qa.id = operator_assignments.assignment_id) AND (qa.scope = 'org'::text) AND public.is_org_owner(qa.organization_id)))))));


--
-- Name: operator_assignments operator_assignments_insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY operator_assignments_insert ON public.operator_assignments FOR INSERT WITH CHECK ((public.is_queue_owner(queue_id) OR public.is_admin() OR ((queue_id IS NULL) AND (EXISTS ( SELECT 1
   FROM public.queue_assignments qa
  WHERE ((qa.id = operator_assignments.assignment_id) AND (qa.scope = 'org'::text) AND public.is_org_owner(qa.organization_id)))))));


--
-- Name: operator_assignments operator_assignments_select; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY operator_assignments_select ON public.operator_assignments FOR SELECT USING ((public.is_queue_owner(queue_id) OR (operator_id = ( SELECT auth.uid() AS uid)) OR public.is_admin() OR ((queue_id IS NULL) AND (EXISTS ( SELECT 1
   FROM public.queue_assignments qa
  WHERE ((qa.id = operator_assignments.assignment_id) AND (qa.scope = 'org'::text) AND public.is_org_owner(qa.organization_id)))))));


--
-- Name: operator_assignments operator_assignments_update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY operator_assignments_update ON public.operator_assignments FOR UPDATE USING ((public.is_queue_owner(queue_id) OR public.is_admin() OR ((queue_id IS NULL) AND (EXISTS ( SELECT 1
   FROM public.queue_assignments qa
  WHERE ((qa.id = operator_assignments.assignment_id) AND (qa.scope = 'org'::text) AND public.is_org_owner(qa.organization_id))))))) WITH CHECK ((public.is_queue_owner(queue_id) OR public.is_admin() OR ((queue_id IS NULL) AND (EXISTS ( SELECT 1
   FROM public.queue_assignments qa
  WHERE ((qa.id = operator_assignments.assignment_id) AND (qa.scope = 'org'::text) AND public.is_org_owner(qa.organization_id)))))));


--
-- Name: operator_invitations; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.operator_invitations ENABLE ROW LEVEL SECURITY;

--
-- Name: operator_invitations operator_invitations_delete_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY operator_invitations_delete_owner ON public.operator_invitations FOR DELETE USING ((public.is_queue_owner(queue_id) OR public.is_admin()));


--
-- Name: operator_invitations operator_invitations_insert_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY operator_invitations_insert_owner ON public.operator_invitations FOR INSERT WITH CHECK (public.is_queue_owner(queue_id));


--
-- Name: operator_invitations operator_invitations_select; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY operator_invitations_select ON public.operator_invitations FOR SELECT USING ((public.is_queue_owner(queue_id) OR public.is_admin()));


--
-- Name: operator_invitations operator_invitations_update_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY operator_invitations_update_owner ON public.operator_invitations FOR UPDATE USING ((public.is_queue_owner(queue_id) OR public.is_admin())) WITH CHECK ((public.is_queue_owner(queue_id) OR public.is_admin()));


--
-- Name: organizations; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;

--
-- Name: organizations organizations_delete_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY organizations_delete_owner ON public.organizations FOR DELETE USING (((( SELECT auth.uid() AS uid) = owner_id) OR public.is_admin()));


--
-- Name: organizations organizations_insert_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY organizations_insert_owner ON public.organizations FOR INSERT WITH CHECK ((( SELECT auth.uid() AS uid) = owner_id));


--
-- Name: organizations organizations_select_public; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY organizations_select_public ON public.organizations FOR SELECT USING (true);


--
-- Name: organizations organizations_update_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY organizations_update_owner ON public.organizations FOR UPDATE USING (((( SELECT auth.uid() AS uid) = owner_id) OR public.is_admin())) WITH CHECK (((( SELECT auth.uid() AS uid) = owner_id) OR public.is_admin()));


--
-- Name: payment_intents; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.payment_intents ENABLE ROW LEVEL SECURITY;

--
-- Name: payouts; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;

--
-- Name: payouts payouts_insert_org; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY payouts_insert_org ON public.payouts FOR INSERT WITH CHECK ((organization_id IN ( SELECT organizations.id
   FROM public.organizations
  WHERE (( SELECT auth.uid() AS uid) = organizations.owner_id))));


--
-- Name: payouts payouts_select_org; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY payouts_select_org ON public.payouts FOR SELECT USING ((organization_id IN ( SELECT organizations.id
   FROM public.organizations
  WHERE (( SELECT auth.uid() AS uid) = organizations.owner_id))));


--
-- Name: payouts payouts_update_org; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY payouts_update_org ON public.payouts FOR UPDATE USING ((organization_id IN ( SELECT organizations.id
   FROM public.organizations
  WHERE (( SELECT auth.uid() AS uid) = organizations.owner_id))));


--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles profiles_select_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY profiles_select_own ON public.profiles FOR SELECT TO authenticated USING (((( SELECT auth.uid() AS uid) = id) OR public.is_admin()));


--
-- Name: profiles profiles_update_own; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY profiles_update_own ON public.profiles FOR UPDATE USING ((( SELECT auth.uid() AS uid) = id)) WITH CHECK ((( SELECT auth.uid() AS uid) = id));


--
-- Name: queue_assignments; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.queue_assignments ENABLE ROW LEVEL SECURITY;

--
-- Name: queue_assignments queue_assignments_delete; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_assignments_delete ON public.queue_assignments FOR DELETE USING ((public.is_queue_owner(queue_id) OR public.is_admin() OR ((queue_id IS NULL) AND (scope = 'org'::text) AND public.is_org_owner(organization_id))));


--
-- Name: queue_assignments queue_assignments_insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_assignments_insert ON public.queue_assignments FOR INSERT WITH CHECK ((public.is_queue_owner(queue_id) OR public.is_admin() OR ((scope = 'org'::text) AND public.is_org_owner(organization_id))));


--
-- Name: queue_assignments queue_assignments_select; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_assignments_select ON public.queue_assignments FOR SELECT USING (((( SELECT auth.uid() AS uid) IS NOT NULL) OR public.is_queue_owner(queue_id) OR public.is_admin() OR (EXISTS ( SELECT 1
   FROM public.queue_operators
  WHERE ((queue_operators.queue_id = queue_assignments.queue_id) AND (queue_operators.operator_id = ( SELECT auth.uid() AS uid))))) OR (EXISTS ( SELECT 1
   FROM (public.queue_monitors qm
     JOIN public.profiles p ON ((p.email = qm.email)))
  WHERE ((qm.queue_id = queue_assignments.queue_id) AND (p.id = ( SELECT auth.uid() AS uid)))))));


--
-- Name: queue_assignments queue_assignments_update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_assignments_update ON public.queue_assignments FOR UPDATE USING ((public.is_queue_owner(queue_id) OR public.is_admin() OR ((queue_id IS NULL) AND (scope = 'org'::text) AND public.is_org_owner(organization_id)))) WITH CHECK ((public.is_queue_owner(queue_id) OR public.is_admin() OR ((scope = 'org'::text) AND public.is_org_owner(organization_id))));


--
-- Name: queue_monitors; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.queue_monitors ENABLE ROW LEVEL SECURITY;

--
-- Name: queue_monitors queue_monitors_insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_monitors_insert ON public.queue_monitors FOR INSERT WITH CHECK (public.is_admin());


--
-- Name: queue_monitors queue_monitors_select; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_monitors_select ON public.queue_monitors FOR SELECT USING ((public.is_queue_owner(queue_id) OR public.is_admin() OR (EXISTS ( SELECT 1
   FROM public.queue_operators
  WHERE ((queue_operators.queue_id = queue_monitors.queue_id) AND (queue_operators.operator_id = ( SELECT auth.uid() AS uid))))) OR (email = ( SELECT profiles.email
   FROM public.profiles
  WHERE (profiles.id = ( SELECT auth.uid() AS uid))
 LIMIT 1))));


--
-- Name: queue_monitors queue_monitors_update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_monitors_update ON public.queue_monitors FOR UPDATE USING ((public.is_queue_owner(queue_id) OR public.is_admin())) WITH CHECK ((public.is_queue_owner(queue_id) OR public.is_admin()));


--
-- Name: queue_operators; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.queue_operators ENABLE ROW LEVEL SECURITY;

--
-- Name: queue_operators queue_operators_delete_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_operators_delete_owner ON public.queue_operators FOR DELETE USING ((public.is_queue_owner(queue_id) OR public.is_admin()));


--
-- Name: queue_operators queue_operators_insert_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_operators_insert_owner ON public.queue_operators FOR INSERT WITH CHECK (public.is_queue_owner(queue_id));


--
-- Name: queue_operators queue_operators_select; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_operators_select ON public.queue_operators FOR SELECT USING ((public.is_queue_owner(queue_id) OR (operator_id = ( SELECT auth.uid() AS uid)) OR public.is_admin() OR public.is_queue_operator(queue_id)));


--
-- Name: queue_operators queue_operators_update_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queue_operators_update_owner ON public.queue_operators FOR UPDATE USING ((public.is_queue_owner(queue_id) OR public.is_admin())) WITH CHECK ((public.is_queue_owner(queue_id) OR public.is_admin()));


--
-- Name: queues; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.queues ENABLE ROW LEVEL SECURITY;

--
-- Name: queues queues_delete_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queues_delete_owner ON public.queues FOR DELETE USING ((public.is_queue_owner(id) OR public.is_admin()));


--
-- Name: queues queues_insert_owner_role; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queues_insert_owner_role ON public.queues FOR INSERT WITH CHECK (((( SELECT auth.uid() AS uid) = owner_id) AND ((EXISTS ( SELECT 1
   FROM public.profiles p
  WHERE ((p.id = ( SELECT auth.uid() AS uid)) AND p.is_queue_owner))) OR public.is_admin()) AND ((organization_id IS NULL) OR public.is_org_owner(organization_id) OR public.is_admin())));


--
-- Name: queues queues_select_public_active; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queues_select_public_active ON public.queues FOR SELECT USING (((status = 'active'::public.queue_status) OR public.is_queue_staff(id) OR public.is_admin()));


--
-- Name: queues queues_update_owner; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY queues_update_owner ON public.queues FOR UPDATE TO authenticated USING ((public.is_queue_owner(id) OR public.is_admin())) WITH CHECK (((public.is_queue_owner(id) OR public.is_admin()) AND ((organization_id IS NULL) OR public.is_org_owner(organization_id) OR public.is_admin())));


--
-- Name: slot_offers; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.slot_offers ENABLE ROW LEVEL SECURITY;

--
-- Name: slot_releases; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.slot_releases ENABLE ROW LEVEL SECURITY;

--
-- Name: slot_watches; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.slot_watches ENABLE ROW LEVEL SECURITY;

--
-- Name: subscription_plans; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

--
-- Name: subscription_plans subscription_plans_select_all; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY subscription_plans_select_all ON public.subscription_plans FOR SELECT USING (true);


--
-- Name: tickets; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;

--
-- Name: tickets tickets_delete; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY tickets_delete ON public.tickets FOR DELETE USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_queue_staff(queue_id) OR public.is_admin()));


--
-- Name: tickets tickets_insert; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY tickets_insert ON public.tickets FOR INSERT WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_queue_staff(queue_id)));


--
-- Name: tickets tickets_select; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY tickets_select ON public.tickets FOR SELECT USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_queue_staff(queue_id) OR public.is_admin() OR public.any_queue_access(queue_id) OR (EXISTS ( SELECT 1
   FROM public.queue_monitors qm
  WHERE ((qm.queue_id = tickets.queue_id) AND (qm.email = (( SELECT auth.jwt() AS jwt) ->> 'email'::text)))))));


--
-- Name: tickets tickets_update; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY tickets_update ON public.tickets FOR UPDATE USING (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_queue_staff(queue_id) OR public.is_admin() OR (EXISTS ( SELECT 1
   FROM public.queue_monitors qm
  WHERE ((qm.queue_id = tickets.queue_id) AND (qm.email = (( SELECT auth.jwt() AS jwt) ->> 'email'::text))))))) WITH CHECK (((user_id = ( SELECT auth.uid() AS uid)) OR public.is_queue_staff(queue_id) OR public.is_admin() OR (EXISTS ( SELECT 1
   FROM public.queue_monitors qm
  WHERE ((qm.queue_id = tickets.queue_id) AND (qm.email = (( SELECT auth.jwt() AS jwt) ->> 'email'::text)))))));


--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: FUNCTION add_queue_operator(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.add_queue_operator(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) TO anon;
GRANT ALL ON FUNCTION public.add_queue_operator(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) TO authenticated;
GRANT ALL ON FUNCTION public.add_queue_operator(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) TO service_role;


--
-- Name: FUNCTION any_queue_access(q_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.any_queue_access(q_id uuid) TO anon;
GRANT ALL ON FUNCTION public.any_queue_access(q_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.any_queue_access(q_id uuid) TO service_role;


--
-- Name: FUNCTION check_email_exists(p_email text); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.check_email_exists(p_email text) TO anon;
GRANT ALL ON FUNCTION public.check_email_exists(p_email text) TO authenticated;
GRANT ALL ON FUNCTION public.check_email_exists(p_email text) TO service_role;


--
-- Name: FUNCTION check_queue_invitation(p_email text, p_queue_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.check_queue_invitation(p_email text, p_queue_id uuid) TO anon;
GRANT ALL ON FUNCTION public.check_queue_invitation(p_email text, p_queue_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.check_queue_invitation(p_email text, p_queue_id uuid) TO service_role;


--
-- Name: FUNCTION count_queue_tickets(q_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.count_queue_tickets(q_id uuid) TO anon;
GRANT ALL ON FUNCTION public.count_queue_tickets(q_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.count_queue_tickets(q_id uuid) TO service_role;


--
-- Name: FUNCTION enforce_queue_activation(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.enforce_queue_activation() TO anon;
GRANT ALL ON FUNCTION public.enforce_queue_activation() TO authenticated;
GRANT ALL ON FUNCTION public.enforce_queue_activation() TO service_role;


--
-- Name: FUNCTION get_assignment_operator_count(p_assignment_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.get_assignment_operator_count(p_assignment_id uuid) TO anon;
GRANT ALL ON FUNCTION public.get_assignment_operator_count(p_assignment_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.get_assignment_operator_count(p_assignment_id uuid) TO service_role;


--
-- Name: FUNCTION get_invitation_by_token(p_token uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.get_invitation_by_token(p_token uuid) TO anon;
GRANT ALL ON FUNCTION public.get_invitation_by_token(p_token uuid) TO authenticated;
GRANT ALL ON FUNCTION public.get_invitation_by_token(p_token uuid) TO service_role;


--
-- Name: FUNCTION get_next_ticket_number(q_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.get_next_ticket_number(q_id uuid) TO anon;
GRANT ALL ON FUNCTION public.get_next_ticket_number(q_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.get_next_ticket_number(q_id uuid) TO service_role;


--
-- Name: FUNCTION get_pending_invitations(p_email text); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.get_pending_invitations(p_email text) TO anon;
GRANT ALL ON FUNCTION public.get_pending_invitations(p_email text) TO authenticated;
GRANT ALL ON FUNCTION public.get_pending_invitations(p_email text) TO service_role;


--
-- Name: FUNCTION get_queue_operator_count(p_queue_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.get_queue_operator_count(p_queue_id uuid) TO anon;
GRANT ALL ON FUNCTION public.get_queue_operator_count(p_queue_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.get_queue_operator_count(p_queue_id uuid) TO service_role;


--
-- Name: FUNCTION handle_new_profile_subscription(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.handle_new_profile_subscription() TO anon;
GRANT ALL ON FUNCTION public.handle_new_profile_subscription() TO authenticated;
GRANT ALL ON FUNCTION public.handle_new_profile_subscription() TO service_role;


--
-- Name: FUNCTION handle_new_queue_owner(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.handle_new_queue_owner() TO anon;
GRANT ALL ON FUNCTION public.handle_new_queue_owner() TO authenticated;
GRANT ALL ON FUNCTION public.handle_new_queue_owner() TO service_role;


--
-- Name: FUNCTION handle_new_user(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.handle_new_user() TO anon;
GRANT ALL ON FUNCTION public.handle_new_user() TO authenticated;
GRANT ALL ON FUNCTION public.handle_new_user() TO service_role;


--
-- Name: FUNCTION is_admin(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_admin() TO anon;
GRANT ALL ON FUNCTION public.is_admin() TO authenticated;
GRANT ALL ON FUNCTION public.is_admin() TO service_role;


--
-- Name: FUNCTION is_org_owner(target_org_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_org_owner(target_org_id uuid) TO anon;
GRANT ALL ON FUNCTION public.is_org_owner(target_org_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_org_owner(target_org_id uuid) TO service_role;


--
-- Name: FUNCTION is_queue_operator(target_queue_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_queue_operator(target_queue_id uuid) TO anon;
GRANT ALL ON FUNCTION public.is_queue_operator(target_queue_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_queue_operator(target_queue_id uuid) TO service_role;


--
-- Name: FUNCTION is_queue_owner(target_queue_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_queue_owner(target_queue_id uuid) TO anon;
GRANT ALL ON FUNCTION public.is_queue_owner(target_queue_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_queue_owner(target_queue_id uuid) TO service_role;


--
-- Name: FUNCTION is_queue_staff(target_queue_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.is_queue_staff(target_queue_id uuid) TO anon;
GRANT ALL ON FUNCTION public.is_queue_staff(target_queue_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.is_queue_staff(target_queue_id uuid) TO service_role;


--
-- Name: FUNCTION notify_attendance_change(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.notify_attendance_change() TO anon;
GRANT ALL ON FUNCTION public.notify_attendance_change() TO authenticated;
GRANT ALL ON FUNCTION public.notify_attendance_change() TO service_role;


--
-- Name: FUNCTION notify_slot_offer_change(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.notify_slot_offer_change() TO anon;
GRANT ALL ON FUNCTION public.notify_slot_offer_change() TO authenticated;
GRANT ALL ON FUNCTION public.notify_slot_offer_change() TO service_role;


--
-- Name: FUNCTION notify_slot_release(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.notify_slot_release() TO anon;
GRANT ALL ON FUNCTION public.notify_slot_release() TO authenticated;
GRANT ALL ON FUNCTION public.notify_slot_release() TO service_role;


--
-- Name: FUNCTION notify_ticket_change(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.notify_ticket_change() TO anon;
GRANT ALL ON FUNCTION public.notify_ticket_change() TO authenticated;
GRANT ALL ON FUNCTION public.notify_ticket_change() TO service_role;


--
-- Name: FUNCTION owner_can_select_own_queue(q_id uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.owner_can_select_own_queue(q_id uuid) TO anon;
GRANT ALL ON FUNCTION public.owner_can_select_own_queue(q_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.owner_can_select_own_queue(q_id uuid) TO service_role;


--
-- Name: FUNCTION protect_orgs_financial_fields(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.protect_orgs_financial_fields() TO anon;
GRANT ALL ON FUNCTION public.protect_orgs_financial_fields() TO authenticated;
GRANT ALL ON FUNCTION public.protect_orgs_financial_fields() TO service_role;


--
-- Name: FUNCTION protect_profiles_role_flags(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.protect_profiles_role_flags() TO anon;
GRANT ALL ON FUNCTION public.protect_profiles_role_flags() TO authenticated;
GRANT ALL ON FUNCTION public.protect_profiles_role_flags() TO service_role;


--
-- Name: FUNCTION redeem_invitation(p_token uuid); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.redeem_invitation(p_token uuid) TO anon;
GRANT ALL ON FUNCTION public.redeem_invitation(p_token uuid) TO authenticated;
GRANT ALL ON FUNCTION public.redeem_invitation(p_token uuid) TO service_role;


--
-- Name: FUNCTION set_operator_assignments(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.set_operator_assignments(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) TO anon;
GRANT ALL ON FUNCTION public.set_operator_assignments(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) TO authenticated;
GRANT ALL ON FUNCTION public.set_operator_assignments(p_queue_id uuid, p_operator_id uuid, p_assignment_ids uuid[]) TO service_role;


--
-- Name: FUNCTION set_updated_at(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.set_updated_at() TO anon;
GRANT ALL ON FUNCTION public.set_updated_at() TO authenticated;
GRANT ALL ON FUNCTION public.set_updated_at() TO service_role;


--
-- Name: FUNCTION sync_assignment_operator_count(); Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON FUNCTION public.sync_assignment_operator_count() TO anon;
GRANT ALL ON FUNCTION public.sync_assignment_operator_count() TO authenticated;
GRANT ALL ON FUNCTION public.sync_assignment_operator_count() TO service_role;


--
-- Name: TABLE account_subscriptions; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.account_subscriptions TO anon;
GRANT ALL ON TABLE public.account_subscriptions TO authenticated;
GRANT ALL ON TABLE public.account_subscriptions TO service_role;


--
-- Name: SEQUENCE ameria_order_id_seq; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON SEQUENCE public.ameria_order_id_seq TO anon;
GRANT ALL ON SEQUENCE public.ameria_order_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.ameria_order_id_seq TO service_role;


--
-- Name: TABLE analytics_snapshots; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.analytics_snapshots TO anon;
GRANT ALL ON TABLE public.analytics_snapshots TO authenticated;
GRANT ALL ON TABLE public.analytics_snapshots TO service_role;


--
-- Name: TABLE attendance_checkin_events; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.attendance_checkin_events TO anon;
GRANT ALL ON TABLE public.attendance_checkin_events TO authenticated;
GRANT ALL ON TABLE public.attendance_checkin_events TO service_role;


--
-- Name: TABLE attendance_occurrences; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.attendance_occurrences TO anon;
GRANT ALL ON TABLE public.attendance_occurrences TO authenticated;
GRANT ALL ON TABLE public.attendance_occurrences TO service_role;


--
-- Name: TABLE attendance_registrations; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.attendance_registrations TO anon;
GRANT ALL ON TABLE public.attendance_registrations TO authenticated;
GRANT ALL ON TABLE public.attendance_registrations TO service_role;


--
-- Name: TABLE categories; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.categories TO anon;
GRANT ALL ON TABLE public.categories TO authenticated;
GRANT ALL ON TABLE public.categories TO service_role;


--
-- Name: TABLE clients; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.clients TO anon;
GRANT ALL ON TABLE public.clients TO authenticated;
GRANT ALL ON TABLE public.clients TO service_role;


--
-- Name: TABLE device_tokens; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.device_tokens TO anon;
GRANT ALL ON TABLE public.device_tokens TO authenticated;
GRANT ALL ON TABLE public.device_tokens TO service_role;


--
-- Name: TABLE notifications; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.notifications TO anon;
GRANT ALL ON TABLE public.notifications TO authenticated;
GRANT ALL ON TABLE public.notifications TO service_role;


--
-- Name: TABLE operator_assignments; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.operator_assignments TO anon;
GRANT ALL ON TABLE public.operator_assignments TO authenticated;
GRANT ALL ON TABLE public.operator_assignments TO service_role;


--
-- Name: TABLE operator_invitations; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.operator_invitations TO anon;
GRANT ALL ON TABLE public.operator_invitations TO authenticated;
GRANT ALL ON TABLE public.operator_invitations TO service_role;


--
-- Name: TABLE organizations; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.organizations TO anon;
GRANT ALL ON TABLE public.organizations TO authenticated;
GRANT ALL ON TABLE public.organizations TO service_role;


--
-- Name: TABLE payment_intents; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.payment_intents TO anon;
GRANT ALL ON TABLE public.payment_intents TO authenticated;
GRANT ALL ON TABLE public.payment_intents TO service_role;


--
-- Name: TABLE payouts; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.payouts TO anon;
GRANT ALL ON TABLE public.payouts TO authenticated;
GRANT ALL ON TABLE public.payouts TO service_role;


--
-- Name: TABLE profiles; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.profiles TO anon;
GRANT ALL ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;


--
-- Name: TABLE queue_assignments; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.queue_assignments TO anon;
GRANT ALL ON TABLE public.queue_assignments TO authenticated;
GRANT ALL ON TABLE public.queue_assignments TO service_role;


--
-- Name: TABLE queue_monitors; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.queue_monitors TO anon;
GRANT ALL ON TABLE public.queue_monitors TO authenticated;
GRANT ALL ON TABLE public.queue_monitors TO service_role;


--
-- Name: TABLE queue_operators; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.queue_operators TO anon;
GRANT ALL ON TABLE public.queue_operators TO authenticated;
GRANT ALL ON TABLE public.queue_operators TO service_role;


--
-- Name: TABLE queues; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.queues TO anon;
GRANT ALL ON TABLE public.queues TO authenticated;
GRANT ALL ON TABLE public.queues TO service_role;


--
-- Name: TABLE slot_offers; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.slot_offers TO anon;
GRANT ALL ON TABLE public.slot_offers TO authenticated;
GRANT ALL ON TABLE public.slot_offers TO service_role;


--
-- Name: TABLE slot_releases; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.slot_releases TO anon;
GRANT ALL ON TABLE public.slot_releases TO authenticated;
GRANT ALL ON TABLE public.slot_releases TO service_role;


--
-- Name: TABLE slot_watches; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.slot_watches TO anon;
GRANT ALL ON TABLE public.slot_watches TO authenticated;
GRANT ALL ON TABLE public.slot_watches TO service_role;


--
-- Name: TABLE subscription_plans; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.subscription_plans TO anon;
GRANT ALL ON TABLE public.subscription_plans TO authenticated;
GRANT ALL ON TABLE public.subscription_plans TO service_role;


--
-- Name: TABLE tickets; Type: ACL; Schema: public; Owner: postgres
--

GRANT ALL ON TABLE public.tickets TO anon;
GRANT ALL ON TABLE public.tickets TO authenticated;
GRANT ALL ON TABLE public.tickets TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--



--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--



--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--



--
-- PostgreSQL database dump complete
--




-- Reference data: subscription_plans
INSERT INTO public.subscription_plans VALUES ('free', 'Free', 'For small teams testing the platform', 0.00, 0.0300, 0.50, 1, '{"forecast_basic": true}', 1, '2026-07-25 18:33:36.676064+00', 'owner', '["1 active queue", "Basic booking", "Manual verification", "Standard commission (3% + $0.50)"]');
INSERT INTO public.subscription_plans VALUES ('consumer_free', 'Free', 'Basic wait-time estimate and today''s best window.', 0.00, NULL, NULL, NULL, '{"forecast_basic": true}', 1, '2026-09-20 15:06:42.959841+00', 'consumer', '["Live wait estimate", "Best window today"]');
INSERT INTO public.subscription_plans VALUES ('premium', 'Premium', 'For growing businesses', 99.00, 0.0200, 0.30, NULL, '{"forecast_basic": true, "analytics_premium": true}', 2, '2026-07-25 18:33:36.676064+00', 'owner', '["Unlimited queues", "Lower commission (2% + $0.30)", "QR auto check-in", "Analytics dashboard", "Priority support"]');
INSERT INTO public.subscription_plans VALUES ('consumer_premium', 'Personal', 'Personal forecast windows, reminders, and freed-slot claims.', 4.99, NULL, NULL, NULL, '{"reminders": true, "freed_slots": true, "forecast_basic": true, "freed_slots_auto": true, "forecast_personal": true}', 2, '2026-09-20 15:06:42.959841+00', 'consumer', '["Personal forecast windows", "Reminders before your booking", "Freed-slot alerts (up to 3 per month)", "Auto-apply freed slots"]');
INSERT INTO public.subscription_plans VALUES ('consumer_pro', 'Pro', 'Book for clients, track who paid, and export your bookings.', 9.99, NULL, NULL, NULL, '{"clients": true, "reminders": true, "freed_slots": true, "client_export": true, "forecast_basic": true, "freed_slots_auto": true, "forecast_personal": true}', 3, '2026-10-08 23:51:45.553224+00', 'consumer', '["Personal forecast windows", "Reminders before your booking", "Freed-slot alerts (up to 3 per month)", "Auto-apply freed slots", "Client list", "Book for a client", "Paid / not-paid tracking", "Export to CSV"]');

-- Cross-schema objects (auth trigger, storage bucket)
-- Cross-schema objects the `public` schema dump cannot carry.
-- Applied after the remote public-schema snapshot during a local DB restore.
-- Keep idempotent: safe to run repeatedly.

-- ---------------------------------------------------------------------------
-- Auto-create a profile row whenever a new auth user is created.
-- (Function lives in public; the trigger sits on auth.users.)
-- ---------------------------------------------------------------------------
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Public storage bucket for queue covers + its access policies.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'queue-covers',
  'queue-covers',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "queue covers public read" on storage.objects;
create policy "queue covers public read"
  on storage.objects for select
  using (bucket_id = 'queue-covers');

drop policy if exists "queue covers insert own folder" on storage.objects;
create policy "queue covers insert own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "queue covers update own folder" on storage.objects;
create policy "queue covers update own folder"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "queue covers delete own folder" on storage.objects;
create policy "queue covers delete own folder"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'queue-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
