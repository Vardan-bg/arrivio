import { sql } from '../db';
import {
  discoveryDocument,
  type DiscoveryKind,
  type DiscoveryInput,
  type DiscoveryOrganization,
  type DiscoveryQueue,
  type DiscoveryEvent,
} from '../shared/discoverability';

export async function readDiscoveryEntity(
  kind: DiscoveryKind,
  id: string,
  locale: string,
  origin: string,
) {
  const [ownership] =
    kind === 'organization'
      ? await sql`select owner_id,id as organization_id from organizations where id=${id}`
      : kind === 'queue'
        ? await sql`select owner_id,organization_id from queues where id=${id}`
        : await sql`select q.owner_id,q.organization_id from attendance_occurrences e join queues q on q.id=e.queue_id where e.id=${id}`;
  if (!ownership) return null;
  const org = async (orgId: string): Promise<DiscoveryOrganization | null> => {
    const [row] = await sql<
      DiscoveryOrganization[]
    >`select o.id,o.status,o.is_indexable,o.default_locale,o.website,o.contact_phone,o.contact_email,
      coalesce((select jsonb_agg(to_jsonb(t)) from organization_translations t where t.organization_id=o.id),'[]') as organization_translations
      from organizations o where o.id=${orgId}`;
    return row ?? null;
  };
  const queue = async (queueId: string): Promise<DiscoveryQueue | null> => {
    const [row] = await sql<
      DiscoveryQueue[]
    >`select q.id,q.status,q.visibility,q.is_indexable,q.default_locale,q.mode,q.is_paid,q.ticket_price,q.currency,q.cover_image_url,
      coalesce((select jsonb_agg(to_jsonb(t)) from queue_translations t where t.queue_id=q.id),'[]') as queue_translations
      from queues q where q.id=${queueId}`;
    return row
      ? {
          ...row,
          organizations: ownership.organization_id ? await org(ownership.organization_id) : null,
        }
      : null;
  };
  let input: DiscoveryInput;
  if (kind === 'organization') {
    const organization = await org(id);
    if (!organization) return null;
    input = { kind, organization };
  } else if (kind === 'queue') {
    const value = await queue(id);
    if (!value || !['booking', 'queue'].includes(value.mode ?? '')) return null;
    input = { kind, queue: value };
  } else {
    const [event] = await sql<
      (DiscoveryEvent & { queue_id: string })[]
    >`select id,queue_id,status,starts_at,ends_at,timezone,cancelled_at,cancelled_venue from attendance_occurrences where id=${id}`;
    if (!event) return null;
    const parent = await queue(event.queue_id);
    if (parent?.mode !== 'attendance') return null;
    input = {
      kind,
      event: {
        ...event,
        starts_at: new Date(event.starts_at).toISOString(),
        ends_at: new Date(event.ends_at).toISOString(),
        queues: parent,
      },
    };
  }
  return {
    ownerId: ownership.owner_id as string,
    organizationId: ownership.organization_id as string | null,
    document: discoveryDocument(input, locale, origin),
  };
}
