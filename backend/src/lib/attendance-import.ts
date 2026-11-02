/**
 * CSV participant import contract (N8 stage 2).
 *
 * This module is deliberately dependency-free: parsing, header mapping and row
 * normalization are pure, so the preview endpoint and the unit tests exercise
 * the same rules. Imported rows are attendance guest records, never accounts.
 */

export const IMPORT_FIELDS = [
  'full_name',
  'first_name',
  'last_name',
  'email',
  'phone',
  'locale',
  'rsvp_status',
  'external_id',
  'note',
  'country_code',
  'city',
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];
export type ImportMapping = Partial<Record<ImportField, string>>;
export type ImportRsvpStatus = 'going' | 'maybe' | 'waitlisted';
export type ImportDuplicatePolicy = 'skip' | 'update';

export type ParsedCsv = {
  headers: string[];
  rows: string[][];
  delimiter: string;
  /** 1-based line number of the header row (blank leading lines are skipped). */
  headerLine: number;
  warnings: string[];
};

export type ImportValues = {
  fullName: string | null;
  email: string | null;
  phone: string | null;
  locale: string;
  rsvpStatus: ImportRsvpStatus;
  externalId: string | null;
  note: string | null;
  countryCode: string | null;
  city: string | null;
};

export type NormalizedImportRow = {
  line: number;
  values: ImportValues;
  errors: string[];
  warnings: string[];
};

export type NormalizeImportOptions = {
  mapping: ImportMapping;
  defaultRsvpStatus: ImportRsvpStatus;
  enabledLocales: readonly string[];
  fallbackLocale: string;
};

export type CsvImportErrorCode =
  | 'empty'
  | 'too_large'
  | 'too_many_rows'
  | 'malformed'
  | 'mapping'
  | 'invalid';

export class CsvImportError extends Error {
  constructor(
    public readonly code: CsvImportErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CsvImportError';
  }
}

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_HEADER = 80;

const FIELD_ALIASES: Record<ImportField, string[]> = {
  full_name: [
    'name',
    'full name',
    'fullname',
    'guest name',
    'attendee',
    'attendee name',
    'participant',
    'participant name',
    'фио',
    'имя и фамилия',
    'имя',
  ],
  first_name: ['first name', 'firstname', 'given name', 'first'],
  last_name: ['last name', 'lastname', 'surname', 'family name', 'last'],
  email: ['email', 'e mail', 'email address', 'mail', 'почта', 'email адрес', 'эл почта'],
  phone: ['phone', 'phone number', 'mobile', 'mobile phone', 'tel', 'telephone', 'телефон'],
  locale: ['locale', 'language', 'lang', 'язык'],
  rsvp_status: ['rsvp', 'rsvp status', 'status', 'attendance status', 'статус', 'rsvp статус'],
  external_id: [
    'external id',
    'externalid',
    'customer id',
    'client id',
    'member id',
    'contact id',
    'id',
  ],
  note: ['note', 'notes', 'comment', 'comments', 'заметка', 'комментарий'],
  country_code: [
    'country code',
    'countrycode',
    'country iso',
    'iso country',
    'iso code',
    'код страны',
  ],
  city: ['city', 'town', 'город'],
};

/** Lowercase, strip diacritics and punctuation so header aliases still match. */
export function normalizeHeader(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9а-яё]+/gi, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function detectDelimiter(text: string): string {
  const firstLine = text.slice(0, text.indexOf('\n') === -1 ? text.length : text.indexOf('\n'));
  let best = ',';
  let bestCount = 0;
  for (const candidate of [',', ';', '\t']) {
    const count = firstLine.split(candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function splitRows(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"' && field.trim() === '') {
      field = '';
      inQuotes = true;
      continue;
    }
    if (char === delimiter) {
      row.push(field);
      field = '';
      continue;
    }
    if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      continue;
    }
    if (char === '\r') continue;
    field += char;
  }
  if (inQuotes) throw new CsvImportError('malformed', 'The CSV ends inside a quoted field.');
  row.push(field);
  rows.push(row);
  return rows;
}

function uniqueHeaders(raw: string[], warnings: string[]): string[] {
  const seen = new Map<string, number>();
  return raw.map((value, index) => {
    let header = value.trim().replace(/\s+/g, ' ').slice(0, MAX_HEADER);
    if (!header) {
      header = `column ${index + 1}`;
      warnings.push(`Column ${index + 1} has no header and was named "${header}".`);
    }
    const key = header.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count > 1) {
      header = `${header} (${count})`;
      warnings.push(`Duplicate header "${value.trim()}" was renamed "${header}".`);
    }
    return header;
  });
}

export function parseCsv(text: string): ParsedCsv {
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) {
    throw new CsvImportError('too_large', 'The CSV is larger than 2 MB.');
  }
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!clean.trim()) throw new CsvImportError('empty', 'The CSV is empty.');
  const delimiter = detectDelimiter(clean);
  const matrix = splitRows(clean, delimiter);
  const headerIndex = matrix.findIndex((row) => row.some((cell) => cell.trim() !== ''));
  if (headerIndex === -1) throw new CsvImportError('empty', 'The CSV has no header row.');
  const warnings: string[] = [];
  const headers = uniqueHeaders(matrix[headerIndex], warnings);
  const rows: string[][] = [];
  let extraCells = 0;
  for (const raw of matrix.slice(headerIndex + 1)) {
    if (!raw.some((cell) => cell.trim() !== '')) continue;
    if (raw.length > headers.length) extraCells += 1;
    const row = new Array<string>(headers.length).fill('');
    for (let index = 0; index < Math.min(raw.length, headers.length); index += 1) {
      row[index] = raw[index];
    }
    rows.push(row);
  }
  if (rows.length === 0) throw new CsvImportError('empty', 'The CSV has no data rows.');
  if (rows.length > MAX_ROWS) {
    throw new CsvImportError('too_many_rows', `The CSV has ${rows.length} rows; the limit is ${MAX_ROWS}.`);
  }
  if (extraCells > 0) {
    warnings.push(`${extraCells} row(s) had more cells than headers; extra cells were ignored.`);
  }
  return { headers, rows, delimiter, headerLine: headerIndex + 1, warnings };
}

export function suggestMapping(headers: string[]): ImportMapping {
  const mapping: ImportMapping = {};
  const used = new Set<string>();
  for (const field of IMPORT_FIELDS) {
    for (const header of headers) {
      if (used.has(header)) continue;
      if (FIELD_ALIASES[field].includes(normalizeHeader(header))) {
        mapping[field] = header;
        used.add(header);
        break;
      }
    }
  }
  return mapping;
}

export type MappingValidation = { mapping: ImportMapping; warnings: string[] };

export function validateMapping(
  headers: string[],
  input: ImportMapping | null | undefined,
): MappingValidation {
  const mapping: ImportMapping = {};
  const usedHeaders = new Set<string>();
  const warnings: string[] = [];
  for (const field of IMPORT_FIELDS) {
    const header = input?.[field];
    if (!header) continue;
    if (!headers.includes(header)) {
      throw new CsvImportError('mapping', `The mapped column "${header}" is not in the CSV.`);
    }
    if (usedHeaders.has(header)) {
      throw new CsvImportError('mapping', `The column "${header}" is mapped more than once.`);
    }
    usedHeaders.add(header);
    mapping[field] = header;
  }
  if (Object.keys(mapping).length === 0) {
    throw new CsvImportError('mapping', 'Map at least one column before previewing.');
  }
  const hasName = Boolean(mapping.full_name || mapping.first_name || mapping.last_name);
  const hasContact = Boolean(mapping.email || mapping.phone);
  if (!hasName && !hasContact) {
    throw new CsvImportError(
      'mapping',
      'Map a name column or at least one contact column (email or phone).',
    );
  }
  if (mapping.full_name && (mapping.first_name || mapping.last_name)) {
    warnings.push('Full name is mapped; the separate first/last name columns are ignored.');
  }
  return { mapping, warnings };
}

function cell(row: string[], headers: string[], header: string | undefined): string {
  if (!header) return '';
  const index = headers.indexOf(header);
  return index === -1 ? '' : (row[index] ?? '').trim();
}

function limited(value: string, max: number, label: string, warnings: string[]): string | null {
  if (!value) return null;
  if (value.length <= max) return value;
  warnings.push(`${label} was shortened to ${max} characters.`);
  return value.slice(0, max);
}

function normalizeEmail(value: string, errors: string[]): string | null {
  if (!value) return null;
  const email = value.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    errors.push('Email is not valid.');
    return null;
  }
  return email;
}

function normalizePhone(value: string): string | null {
  const phone = value.trim();
  if (!phone) return null;
  return phone.slice(0, 50);
}

function normalizeRsvp(
  value: string,
  fallback: ImportRsvpStatus,
  errors: string[],
): ImportRsvpStatus {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return fallback;
  if (['going', 'yes', 'true', '1', 'attending', 'confirmed', 'иду'].includes(normalized))
    return 'going';
  if (['maybe', 'perhaps', 'possibly', 'может быть'].includes(normalized)) return 'maybe';
  if (['waitlisted', 'waitlist', 'waiting', 'лист ожидания'].includes(normalized))
    return 'waitlisted';
  errors.push(`RSVP status "${value}" must be going, maybe or waitlisted.`);
  return fallback;
}

function normalizeLocale(
  value: string,
  enabled: readonly string[],
  fallback: string,
  warnings: string[],
): string {
  const raw = value.trim().replace('_', '-').toLowerCase();
  if (!raw) return fallback;
  const primary = raw.split('-')[0];
  if (enabled.includes(raw)) return raw;
  if (enabled.includes(primary)) return primary;
  warnings.push(`Language "${value}" is not enabled; ${fallback} is used instead.`);
  return fallback;
}

function normalizeCountry(value: string, warnings: string[]): string | null {
  if (!value) return null;
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) {
    warnings.push(`Country code "${value}" is not ISO 3166-1 alpha-2 and was ignored.`);
    return null;
  }
  return code;
}

export function normalizeImportRows(
  parsed: ParsedCsv,
  options: NormalizeImportOptions,
): NormalizedImportRow[] {
  const { mapping, defaultRsvpStatus, enabledLocales, fallbackLocale } = options;
  const result: NormalizedImportRow[] = [];
  for (let index = 0; index < parsed.rows.length; index += 1) {
    const row = parsed.rows[index];
    const line = parsed.headerLine + index + 1;
    const errors: string[] = [];
    const warnings: string[] = [];
    const fullFromParts = [cell(row, parsed.headers, mapping.first_name), cell(row, parsed.headers, mapping.last_name)]
      .filter(Boolean)
      .join(' ');
    const fullName = limited(
      cell(row, parsed.headers, mapping.full_name) || fullFromParts,
      200,
      'Name',
      warnings,
    );
    const email = normalizeEmail(cell(row, parsed.headers, mapping.email), errors);
    const phone = normalizePhone(cell(row, parsed.headers, mapping.phone));
    if (!fullName && !email && !phone) {
      errors.push('A name, email or phone is required.');
    }
    if (mapping.full_name && fullFromParts) {
      warnings.push('First/last name columns were ignored because full name is mapped.');
    }
    const locale = normalizeLocale(
      cell(row, parsed.headers, mapping.locale),
      enabledLocales,
      fallbackLocale,
      warnings,
    );
    const rsvpStatus = normalizeRsvp(
      cell(row, parsed.headers, mapping.rsvp_status),
      defaultRsvpStatus,
      errors,
    );
    const externalId = limited(
      cell(row, parsed.headers, mapping.external_id),
      200,
      'External ID',
      warnings,
    );
    const note = limited(cell(row, parsed.headers, mapping.note), 1000, 'Note', warnings);
    const countryCode = normalizeCountry(
      cell(row, parsed.headers, mapping.country_code),
      warnings,
    );
    const city = limited(cell(row, parsed.headers, mapping.city), 120, 'City', warnings);
    result.push({
      line,
      values: {
        fullName,
        email,
        phone,
        locale,
        rsvpStatus,
        externalId,
        note,
        countryCode,
        city,
      },
      errors,
      warnings,
    });
  }
  return result;
}

/** Digits-only identity for phone matching; too short a value is not an identity. */
export function phoneKey(value: string | null): string | null {
  if (!value) return null;
  const digits = value.replace(/\D+/g, '');
  return digits.length >= 5 ? digits : null;
}

/** Combined row limit exported for the service and UI copy. */
export const ATTENDANCE_IMPORT_MAX_ROWS = MAX_ROWS;
