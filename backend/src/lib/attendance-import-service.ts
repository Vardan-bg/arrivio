import { createHash, randomBytes, randomInt } from 'node:crypto';

import type { TransactionSql } from 'postgres';

import { sql } from '../db';
import { ATTENDANCE_CODE_ALPHABET, ATTENDANCE_CODE_LENGTH } from '../shared/attendance-code';
import { encryptSecret } from './attendance-secrets';
import {
  CsvImportError,
  normalizeImportRows,
  parseCsv,
  phoneKey,
  suggestMapping,
  validateMapping,
  type ImportDuplicatePolicy,
  type ImportMapping,
  type ImportRsvpStatus,
  type ImportValues,
  type NormalizedImportRow,
  type ParsedCsv,
} from './attendance-import';
import { getStaffRole } from './tickets';

type OccurrenceRow = {
  id: string;
  queue_id: string;
  starts_at: Date | string;
  ends_at: Date | string;
  status: 'active' | 'closed' | 'cancelled';
  capacity: number | string | null;
  delivery_scope: string;
  queue_default_locale: string | null;
};

type ExistingRegistration = {
  id: string;
  guest_name: string | null;
  guest_email: string | null;
  guest_phone: string | null;
  guest_locale: string | null;
  rsvp_status: string;
  attendance_status: string;
  external_id: string | null;
  owner_note: string | null;
  country_code: string | null;
  city: string | null;
};

export type ImportErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'invalid'
  | 'closed'
  | 'too_many_rows'
  | 'mapping';

type Failure = { ok: false; code: ImportErrorCode; error: string };

export type ImportRequest = {
  csvText: string;
  sourceName?: string;
  mapping?: ImportMapping | null;
  duplicatePolicy?: string;
  defaultRsvpStatus?: string;
};

export type ImportRowPreview = {
  line: number;
  status: 'new' | 'update' | 'skip' | 'invalid';
  values: ImportValues;
  errors: string[];
  warnings: string[];
  duplicate?: {
    registrationId: string;
    matchedBy: 'external_id' | 'email' | 'phone' | 'file';
    existingLine?: number;
    existingStatus?: string;
  };
  updateFields: string[];
  projectedRsvpStatus?: ImportRsvpStatus;
};

export type ImportCounts = {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  invalid: number;
  duplicates: number;
  waitlisted: number;
  recipients: number;
};

export type ImportPreview = {
  headers: string[];
  mapping: ImportMapping;
  suggestedMapping: ImportMapping;
  counts: ImportCounts;
  capacity: number | null;
  goingCount: number;
  projectedGoingCount: number;
  sample: ImportRowPreview[];
  truncated: boolean;
  warnings: string[];
};

export type ImportPreviewResult = ({ ok: true } & ImportPreview) | Failure;

export type ImportCommitResult =
  | {
      ok: true;
      batchId: string;
      counts: ImportCounts;
      recipients: number;
    }
  | Failure;

export type ImportInvitationResult =
  | { ok: true; queued: number; eligible: number; alreadyInvited: number }
  | Failure;

type ClassifiedRow = ImportRowPreview;

function hashSecret(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function randomSecret(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

function randomRecoveryCode(): string {
  let code = '';
  for (let index = 0; index < ATTENDANCE_CODE_LENGTH; index += 1) {
    code += ATTENDANCE_CODE_ALPHABET[randomInt(ATTENDANCE_CODE_ALPHABET.length)];
  }
  return code;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function loadOccurrence(occurrenceId: string): Promise<OccurrenceRow | null> {
  if (!isUuid(occurrenceId)) return null;
  const [row] = await sql<OccurrenceRow[]>`
    select ao.id, ao.queue_id, ao.starts_at, ao.ends_at, ao.status, ao.capacity,
      ao.delivery_scope, q.default_locale as queue_default_locale
    from attendance_occurrences ao
    join queues q on q.id = ao.queue_id
    where ao.id = ${occurrenceId} and q.mode = 'attendance'`;
  return row ?? null;
}

async function loadExisting(occurrenceId: string): Promise<ExistingRegistration[]> {
  return sql<ExistingRegistration[]>`
    select id, guest_name, guest_email, guest_phone, guest_locale, rsvp_status,
      attendance_status, external_id, owner_note, country_code, city
    from attendance_registrations
    where occurrence_id = ${occurrenceId}
    order by created_at asc, id asc`;
}

async function loadEnabledLocales(): Promise<string[]> {
  const rows = await sql<{ code: string }[]>`select code from languages where enabled`;
  return rows.map((row) => row.code);
}

type RequestSettings = {
  ok: true;
  duplicatePolicy: ImportDuplicatePolicy;
  defaultRsvpStatus: ImportRsvpStatus;
  sourceName: string;
};

function validateRequest(request: ImportRequest): RequestSettings | Failure {
  const duplicatePolicy = request.duplicatePolicy ?? 'skip';
  if (duplicatePolicy !== 'skip' && duplicatePolicy !== 'update') {
    return { ok: false, code: 'invalid', error: 'Duplicate policy must be skip or update.' };
  }
  const defaultRsvpStatus = request.defaultRsvpStatus ?? 'going';
  if (!['going', 'maybe', 'waitlisted'].includes(defaultRsvpStatus)) {
    return { ok: false, code: 'invalid', error: 'Default RSVP status is not supported.' };
  }
  const sourceName = (request.sourceName ?? 'participants.csv').trim().slice(0, 200) || 'participants.csv';
  if (!request.csvText || !request.csvText.trim()) {
    return { ok: false, code: 'invalid', error: 'The CSV is empty.' };
  }
  return {
    ok: true,
    duplicatePolicy,
    defaultRsvpStatus: defaultRsvpStatus as ImportRsvpStatus,
    sourceName,
  };
}

type PreparedImport = {
  ok: true;
  parsed: ParsedCsv;
  mapping: ImportMapping;
  suggestedMapping: ImportMapping;
  rows: NormalizedImportRow[];
  warnings: string[];
  duplicatePolicy: ImportDuplicatePolicy;
  defaultRsvpStatus: ImportRsvpStatus;
  sourceName: string;
};

function prepareImport(
  request: ImportRequest,
  enabledLocales: string[],
  fallbackLocale: string,
): PreparedImport | Failure {
  const settings = validateRequest(request);
  if (!settings.ok) return settings;
  let parsed: ParsedCsv;
  try {
    parsed = parseCsv(request.csvText);
  } catch (error) {
    if (error instanceof CsvImportError) {
      return { ok: false, code: 'invalid', error: error.message };
    }
    throw error;
  }
  let mapping = request.mapping ?? null;
  const suggestedMapping = suggestMapping(parsed.headers);
  if (!mapping || Object.keys(mapping).length === 0) mapping = suggestedMapping;
  let validatedMapping: MappingLike;
  try {
    validatedMapping = validateMapping(parsed.headers, mapping);
  } catch (error) {
    if (error instanceof CsvImportError) return { ok: false, code: 'mapping', error: error.message };
    throw error;
  }
  const rows = normalizeImportRows(parsed, {
    mapping: validatedMapping.mapping,
    defaultRsvpStatus: settings.defaultRsvpStatus,
    enabledLocales,
    fallbackLocale,
  });
  return {
    ok: true,
    parsed,
    mapping: validatedMapping.mapping,
    suggestedMapping,
    rows,
    warnings: [...parsed.warnings, ...validatedMapping.warnings],
    duplicatePolicy: settings.duplicatePolicy,
    defaultRsvpStatus: settings.defaultRsvpStatus,
    sourceName: settings.sourceName,
  };
}

type MappingLike = { mapping: ImportMapping; warnings: string[] };

function classify(
  rows: NormalizedImportRow[],
  existing: ExistingRegistration[],
  policy: ImportDuplicatePolicy,
  capacity: number | null,
  fallbackLocale: string,
): {
  classified: ClassifiedRow[];
  counts: ImportCounts;
  capacity: number | null;
  goingCount: number;
  projectedGoingCount: number;
} {
  const byEmail = new Map<string, ExistingRegistration>();
  const byPhone = new Map<string, ExistingRegistration>();
  const byExternal = new Map<string, ExistingRegistration>();
  let goingCount = 0;
  for (const entry of existing) {
    const email = entry.guest_email?.trim().toLowerCase();
    if (email && !byEmail.has(email)) byEmail.set(email, entry);
    const phone = phoneKey(entry.guest_phone);
    if (phone && !byPhone.has(phone)) byPhone.set(phone, entry);
    if (entry.external_id && !byExternal.has(entry.external_id)) byExternal.set(entry.external_id, entry);
    if (entry.rsvp_status === 'going') goingCount += 1;
  }
  const initialGoingCount = goingCount;
  const seenEmail = new Map<string, number>();
  const seenPhone = new Map<string, number>();
  const seenExternal = new Map<string, number>();
  const seenRegistration = new Set<string>();
  const counts: ImportCounts = {
    total: rows.length,
    created: 0,
    updated: 0,
    skipped: 0,
    invalid: 0,
    duplicates: 0,
    waitlisted: 0,
    recipients: 0,
  };
  const classified: ClassifiedRow[] = [];
  for (const row of rows) {
    const preview: ClassifiedRow = {
      line: row.line,
      status: 'invalid',
      values: row.values,
      errors: [...row.errors],
      warnings: [...row.warnings],
      updateFields: [],
    };
    if (row.errors.length > 0) {
      counts.invalid += 1;
      classified.push(preview);
      continue;
    }
    const email = row.values.email;
    const phone = phoneKey(row.values.phone);
    const external = row.values.externalId;
    const fileMatch =
      (email ? seenEmail.get(email) : undefined) ??
      (phone ? seenPhone.get(phone) : undefined) ??
      (external ? seenExternal.get(external) : undefined);
    if (fileMatch) {
      preview.status = 'skip';
      preview.warnings.push(`Duplicate of line ${fileMatch}; the later row was skipped.`);
      preview.duplicate = { registrationId: '', matchedBy: 'file', existingLine: fileMatch };
      counts.skipped += 1;
      counts.duplicates += 1;
      classified.push(preview);
      continue;
    }
    if (email) seenEmail.set(email, row.line);
    if (phone) seenPhone.set(phone, row.line);
    if (external) seenExternal.set(external, row.line);
    const matched =
      (external ? byExternal.get(external) : undefined) ??
      (email ? byEmail.get(email) : undefined) ??
      (phone ? byPhone.get(phone) : undefined);
    if (matched) {
      counts.duplicates += 1;
      preview.duplicate = {
        registrationId: matched.id,
        matchedBy: external && byExternal.get(external) === matched
          ? 'external_id'
          : email && byEmail.get(email) === matched
            ? 'email'
            : 'phone',
        existingStatus: matched.rsvp_status,
      };
      if (seenRegistration.has(matched.id)) {
        preview.status = 'skip';
        preview.warnings.push('Another row already updates this registration.');
        counts.skipped += 1;
        classified.push(preview);
        continue;
      }
      const fields: string[] = [];
      if (!matched.guest_name && row.values.fullName) fields.push('guest_name');
      if (!matched.guest_email && row.values.email) fields.push('guest_email');
      if (!matched.guest_phone && row.values.phone) fields.push('guest_phone');
      if (!matched.external_id && row.values.externalId) fields.push('external_id');
      if (!matched.owner_note && row.values.note) fields.push('owner_note');
      if (!matched.country_code && row.values.countryCode) fields.push('country_code');
      if (!matched.city && row.values.city) fields.push('city');
      if (
        (matched.guest_name && row.values.fullName && matched.guest_name !== row.values.fullName) ||
        (matched.guest_email && row.values.email && matched.guest_email !== row.values.email) ||
        (matched.guest_phone && row.values.phone && matched.guest_phone !== row.values.phone)
      ) {
        preview.warnings.push('Existing non-empty contact details were kept; only empty fields can be filled.');
      }
      if (policy === 'skip' || fields.length === 0) {
        preview.status = 'skip';
        if (policy === 'skip') preview.warnings.push('Existing participant skipped by the duplicate policy.');
        counts.skipped += 1;
      } else {
        preview.status = 'update';
        preview.updateFields = fields;
        seenRegistration.add(matched.id);
        counts.updated += 1;
      }
      classified.push(preview);
      continue;
    }
    let projected = row.values.rsvpStatus;
    if (
      projected === 'going' &&
      capacity !== null &&
      goingCount >= capacity
    ) {
      projected = 'waitlisted';
      preview.warnings.push('Capacity is full, so this participant is imported as waitlisted.');
      counts.waitlisted += 1;
    }
    if (projected === 'going') goingCount += 1;
    preview.status = 'new';
    preview.projectedRsvpStatus = projected;
    counts.created += 1;
    if (row.values.email) counts.recipients += 1;
    classified.push(preview);
  }
  return { classified, counts, capacity, goingCount: initialGoingCount, projectedGoingCount: goingCount };
}

async function assertImportable(
  occurrence: OccurrenceRow,
  userId: string,
): Promise<Failure | null> {
  const role = await getStaffRole(occurrence.queue_id, userId);
  if (!role || role === 'monitor') {
    return { ok: false, code: 'forbidden', error: 'Only the event owner or an operator can import participants.' };
  }
  if (occurrence.status !== 'active') {
    return { ok: false, code: 'closed', error: 'Participants can be imported only for an active date.' };
  }
  if (new Date(occurrence.ends_at).getTime() <= Date.now()) {
    return { ok: false, code: 'closed', error: 'Participants can be imported only before the date ends.' };
  }
  return null;
}

export async function previewAttendanceImport(
  occurrenceId: string,
  userId: string,
  request: ImportRequest,
): Promise<ImportPreviewResult> {
  const occurrence = await loadOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found.' };
  const denied = await assertImportable(occurrence, userId);
  if (denied) return denied;
  const [enabledLocales, existing] = await Promise.all([loadEnabledLocales(), loadExisting(occurrenceId)]);
  const fallbackLocale = normalizeLocaleFallback(occurrence.queue_default_locale, enabledLocales);
  const prepared = prepareImport(request, enabledLocales, fallbackLocale);
  if (!prepared.ok) return prepared;
  const data = prepared;
  const result = classify(
    data.rows,
    existing,
    data.duplicatePolicy,
    occurrence.capacity === null ? null : Number(occurrence.capacity),
    fallbackLocale,
  );
  return {
    ok: true,
    headers: data.parsed.headers,
    mapping: data.mapping,
    suggestedMapping: data.suggestedMapping,
    counts: result.counts,
    capacity: occurrence.capacity === null ? null : Number(occurrence.capacity),
    goingCount: result.goingCount,
    projectedGoingCount: result.projectedGoingCount,
    sample: result.classified.slice(0, 50),
    truncated: result.classified.length > 50,
    warnings: data.warnings,
  };
}

function normalizeLocaleFallback(
  queueDefault: string | null,
  enabled: readonly string[],
): string {
  const candidate = (queueDefault ?? 'en').toLowerCase();
  if (enabled.includes(candidate)) return candidate;
  const primary = candidate.split('-')[0];
  if (enabled.includes(primary)) return primary;
  return enabled.includes('en') ? 'en' : (enabled[0] ?? 'en');
}

type CommitRowOutcome = {
  line: number;
  status: ClassifiedRow['status'];
  registrationId?: string;
  reason?: string;
};

export async function commitAttendanceImport(
  occurrenceId: string,
  userId: string,
  request: ImportRequest,
): Promise<ImportCommitResult> {
  const initial = await loadOccurrence(occurrenceId);
  if (!initial) return { ok: false, code: 'not_found', error: 'Occurrence not found.' };
  const denied = await assertImportable(initial, userId);
  if (denied) return denied;
  const enabledLocales = await loadEnabledLocales();
  const fallbackLocale = normalizeLocaleFallback(initial.queue_default_locale, enabledLocales);
  const prepared = prepareImport(request, enabledLocales, fallbackLocale);
  if (!prepared.ok) return prepared;
  const data = prepared;
  try {
    const committed = await sql.begin(async (tx) => {
      // Serialize capacity decisions for this date with RSVP/cancel batches.
      const [occurrence] = await tx<OccurrenceRow[]>`
        select ao.id, ao.queue_id, ao.starts_at, ao.ends_at, ao.status, ao.capacity,
          ao.delivery_scope, q.default_locale as queue_default_locale
        from attendance_occurrences ao join queues q on q.id = ao.queue_id
        where ao.id = ${occurrenceId} and q.mode = 'attendance'
        for update of ao`;
      if (!occurrence) return { ok: false as const, code: 'not_found' as const, error: 'Occurrence not found.' };
      const existing = await loadExistingTx(tx, occurrenceId);
      const result = classify(
        data.rows,
        existing,
        data.duplicatePolicy,
        occurrence.capacity === null ? null : Number(occurrence.capacity),
        fallbackLocale,
      );
      const [batch] = await tx<{ id: string }[]>`
        insert into attendance_import_batches (
          occurrence_id, created_by, source_name, mapping, duplicate_policy, default_rsvp_status
        ) values (
          ${occurrenceId}, ${userId}, ${data.sourceName},
          ${JSON.stringify(data.mapping)}::jsonb, ${data.duplicatePolicy}, ${data.defaultRsvpStatus}
        ) returning id`;
      const batchId = batch.id;
      const outcomes: CommitRowOutcome[] = [];
      const counts: ImportCounts = {
        total: result.classified.length,
        created: 0,
        updated: 0,
        skipped: 0,
        invalid: 0,
        duplicates: result.counts.duplicates,
        waitlisted: 0,
        recipients: 0,
      };
      for (const row of result.classified) {
        if (row.status === 'invalid') {
          counts.invalid += 1;
          outcomes.push({
            line: row.line,
            status: 'invalid',
            reason: row.errors.join(' '),
          });
          continue;
        }
        if (row.status === 'skip') {
          counts.skipped += 1;
          outcomes.push({
            line: row.line,
            status: 'skip',
            reason: row.warnings.join(' ') || 'skipped',
          });
          continue;
        }
        if (row.status === 'update') {
          const matched = await findRegistrationTx(tx, occurrenceId, row);
          if (!matched) {
            counts.skipped += 1;
            outcomes.push({ line: row.line, status: 'skip', reason: 'duplicate_not_found' });
            continue;
          }
          const values = row.values;
          const updates: Record<string, string> = {};
          if (row.updateFields.includes('guest_name') && values.fullName)
            updates.guest_name = values.fullName;
          if (row.updateFields.includes('guest_email') && values.email)
            updates.guest_email = values.email;
          if (row.updateFields.includes('guest_phone') && values.phone)
            updates.guest_phone = values.phone;
          if (row.updateFields.includes('external_id') && values.externalId)
            updates.external_id = values.externalId;
          if (row.updateFields.includes('owner_note') && values.note)
            updates.owner_note = values.note;
          if (row.updateFields.includes('country_code') && values.countryCode)
            updates.country_code = values.countryCode;
          if (row.updateFields.includes('city') && values.city) updates.city = values.city;
          if (Object.keys(updates).length > 0) {
            await tx`update attendance_registrations set ${tx(updates)} where id = ${matched.id}`;
            counts.updated += 1;
            outcomes.push({
              line: row.line,
              status: 'update',
              registrationId: matched.id,
              reason: `filled:${Object.keys(updates).join(',')}`,
            });
          } else {
            counts.skipped += 1;
            outcomes.push({ line: row.line, status: 'skip', reason: 'nothing_to_update' });
          }
          continue;
        }
        const projected = row.projectedRsvpStatus ?? row.values.rsvpStatus;
        const qrSecret = randomSecret();
        const manageToken = randomSecret(24);
        const recoveryCode = randomRecoveryCode();
        const inserted = await tx<{ id: string }[]>`
          insert into attendance_registrations (
            occurrence_id, user_id, guest_name, guest_email, guest_phone, rsvp_status,
            attendance_status, qr_secret_hash, manage_token_hash, recovery_code_hash,
            qr_secret_encrypted, recovery_code_encrypted, guest_locale, manage_token_encrypted,
            external_id, owner_note, country_code, city, import_batch_id, suppress_delivery
          ) values (
            ${occurrenceId}, null, ${row.values.fullName}, ${row.values.email}, ${row.values.phone},
            ${projected}, 'not_checked_in', ${hashSecret(qrSecret)}, ${hashSecret(manageToken)},
            ${hashSecret(recoveryCode)}, ${encryptSecret(qrSecret)}, ${encryptSecret(recoveryCode)},
            ${row.values.locale}, ${encryptSecret(manageToken)}, ${row.values.externalId},
            ${row.values.note}, ${row.values.countryCode}, ${row.values.city}, ${batchId}, true
          )
          on conflict (occurrence_id, external_id) do nothing
          returning id`;
        if (!inserted[0]) {
          counts.skipped += 1;
          outcomes.push({ line: row.line, status: 'skip', reason: 'duplicate_external_id' });
          continue;
        }
        if (projected === 'waitlisted') counts.waitlisted += 1;
        counts.created += 1;
        if (row.values.email) counts.recipients += 1;
        outcomes.push({
          line: row.line,
          status: 'new',
          registrationId: inserted[0].id,
          reason: projected === 'waitlisted' ? 'waitlisted_capacity' : undefined,
        });
      }
      await tx`
        update attendance_import_batches
        set counts = ${JSON.stringify(counts)}::jsonb, rows = ${JSON.stringify(outcomes)}::jsonb
        where id = ${batchId}`;
      return { ok: true as const, batchId, counts, recipients: counts.recipients };
    });
    return committed;
  } catch (error) {
    if (error instanceof CsvImportError) {
      return { ok: false, code: 'mapping', error: error.message };
    }
    throw error;
  }
}

async function loadExistingTx(
  tx: TransactionSql,
  occurrenceId: string,
): Promise<ExistingRegistration[]> {
  return tx<ExistingRegistration[]>`
    select id, guest_name, guest_email, guest_phone, guest_locale, rsvp_status,
      attendance_status, external_id, owner_note, country_code, city
    from attendance_registrations
    where occurrence_id = ${occurrenceId}
    order by created_at asc, id asc`;
}

async function findRegistrationTx(
  tx: TransactionSql,
  occurrenceId: string,
  row: ClassifiedRow,
): Promise<{ id: string; guest_email: string | null } | null> {
  const matched = row.duplicate?.registrationId;
  if (matched) {
    const [entry] = await tx<{ id: string; guest_email: string | null }[]>`
      select id, guest_email from attendance_registrations
      where id = ${matched} and occurrence_id = ${occurrenceId}`;
    return entry ?? null;
  }
  const [entry] = await tx<{ id: string; guest_email: string | null }[]>`
    select id, guest_email from attendance_registrations
    where occurrence_id = ${occurrenceId}
      and (
        (${row.values.externalId}::text is not null and external_id = ${row.values.externalId})
        or (${row.values.email}::text is not null and lower(guest_email) = ${row.values.email})
      )
    order by created_at asc limit 1`;
  return entry ?? null;
}

export async function sendImportInvitations(
  batchId: string,
  userId: string,
): Promise<ImportInvitationResult> {
  if (!isUuid(batchId)) return { ok: false, code: 'not_found', error: 'Import batch not found.' };
  const [batch] = await sql<{ id: string; occurrence_id: string; queue_id: string }[]>`
    select b.id, b.occurrence_id, ao.queue_id
    from attendance_import_batches b
    join attendance_occurrences ao on ao.id = b.occurrence_id
    where b.id = ${batchId}`;
  if (!batch) return { ok: false, code: 'not_found', error: 'Import batch not found.' };
  const role = await getStaffRole(batch.queue_id, userId);
  if (!role || role === 'monitor') {
    return { ok: false, code: 'forbidden', error: 'Only the event owner or an operator can send invitations.' };
  }
  const [eligibleRow] = await sql<{ count: number | string }[]>`
    select count(*)::int as count from attendance_registrations
    where import_batch_id = ${batchId} and guest_email is not null`;
  const eligible = Number(eligibleRow?.count ?? 0);
  if (eligible === 0) return { ok: true, queued: 0, eligible: 0, alreadyInvited: 0 };
  const inserted = await sql<{ id: string }[]>`
    insert into notifications (
      user_id, recipient_email, recipient_locale, type, channel, dedupe_key, data,
      attendance_registration_id, attendance_occurrence_id, occurrence_version,
      registration_version, scheduled_at, status, delivery_scope
    )
    select r.user_id, r.guest_email, coalesce(p.locale, r.guest_locale, 'en'),
      'attendance_import_invite', 'email',
      'attendance-import-invite:' || b.id || ':' || r.id,
      jsonb_build_object('type', 'attendance_import_invite', 'queueId', q.id,
        'occurrenceId', ao.id, 'batchId', b.id),
      r.id, ao.id, ao.message_version, r.message_version, now(), 'scheduled', ao.delivery_scope
    from attendance_registrations r
    join attendance_import_batches b on b.id = r.import_batch_id
    join attendance_occurrences ao on ao.id = b.occurrence_id
    join queues q on q.id = ao.queue_id
    left join profiles p on p.id = r.user_id
    where b.id = ${batchId} and r.guest_email is not null
    on conflict (dedupe_key) do nothing
    returning id`;
  const queued = inserted.length;
  await sql`
    update attendance_import_batches
    set invited_at = coalesce(invited_at, now()), invitation_count = invitation_count + ${queued}
    where id = ${batchId}`;
  return { ok: true, queued, eligible, alreadyInvited: Math.max(0, eligible - queued) };
}

export type ImportBatchSummary = {
  id: string;
  sourceName: string;
  counts: ImportCounts;
  createdAt: string;
  invitedAt: string | null;
  invitationCount: number;
};

function parseCounts(value: unknown): ImportCounts {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as ImportCounts;
    } catch {
      /* fall through to an empty summary */
    }
  }
  if (value && typeof value === 'object') return value as ImportCounts;
  return {
    total: 0,
    created: 0,
    updated: 0,
    skipped: 0,
    invalid: 0,
    duplicates: 0,
    waitlisted: 0,
    recipients: 0,
  };
}

export async function listImportBatches(
  occurrenceId: string,
  userId: string,
): Promise<({ ok: true; batches: ImportBatchSummary[] } | Failure)> {
  const occurrence = await loadOccurrence(occurrenceId);
  if (!occurrence) return { ok: false, code: 'not_found', error: 'Occurrence not found.' };
  const role = await getStaffRole(occurrence.queue_id, userId);
  if (!role || role === 'monitor') {
    return { ok: false, code: 'forbidden', error: 'Only the event owner or an operator can view imports.' };
  }
  const rows = await sql<
    {
      id: string;
      source_name: string;
      counts: ImportCounts;
      created_at: Date | string;
      invited_at: Date | string | null;
      invitation_count: number | string;
    }[]
  >`
    select id, source_name, counts, created_at, invited_at, invitation_count
    from attendance_import_batches
    where occurrence_id = ${occurrenceId}
    order by created_at desc limit 20`;
  return {
    ok: true,
    batches: rows.map((row) => ({
      id: row.id,
      sourceName: row.source_name,
      counts: parseCounts(row.counts),
      createdAt: new Date(row.created_at).toISOString(),
      invitedAt: row.invited_at ? new Date(row.invited_at).toISOString() : null,
      invitationCount: Number(row.invitation_count ?? 0),
    })),
  };
}
