import { describe, expect, it } from 'vitest';

import {
  CsvImportError,
  normalizeImportRows,
  parseCsv,
  phoneKey,
  suggestMapping,
  validateMapping,
} from '../src/lib/attendance-import';

describe('CSV parsing', () => {
  it('parses quoted commas, quoted newlines, BOM and CRLF', () => {
    const parsed = parseCsv(
      '\uFEFFName,Note,Email\r\n"Ada, Lovelace","first line\nsecond line",ada@example.test\r\n',
    );
    expect(parsed.headers).toEqual(['Name', 'Note', 'Email']);
    expect(parsed.rows).toEqual([
      ['Ada, Lovelace', 'first line\nsecond line', 'ada@example.test'],
    ]);
    expect(parsed.headerLine).toBe(1);
  });

  it('detects a semicolon delimiter and keeps blank rows out', () => {
    const parsed = parseCsv('Name;Email\n\nAda;ada@example.test\n;\n');
    expect(parsed.delimiter).toBe(';');
    expect(parsed.rows).toEqual([['Ada', 'ada@example.test']]);
  });

  it('renames duplicate and empty headers instead of guessing', () => {
    const parsed = parseCsv('Name,Name,\nAda,Ada,ignored\n');
    expect(parsed.headers).toEqual(['Name', 'Name (2)', 'column 3']);
    expect(parsed.warnings.some((warning) => warning.includes('Duplicate header'))).toBe(true);
  });

  it('rejects an empty file, a missing header and unclosed quotes', () => {
    expect(() => parseCsv('')).toThrow(CsvImportError);
    expect(() => parseCsv('   ')).toThrow(CsvImportError);
    expect(() => parseCsv('Name,Email\n"Ada,ada@example.test\n')).toThrow(/quoted field/);
  });
});

describe('mapping', () => {
  it('suggests aliases without reusing a column', () => {
    const mapping = suggestMapping(['Full Name', 'E-mail', 'Phone', 'Language', 'RSVP Status']);
    expect(mapping).toEqual({
      full_name: 'Full Name',
      email: 'E-mail',
      phone: 'Phone',
      locale: 'Language',
      rsvp_status: 'RSVP Status',
    });
  });

  it('requires a mapped column and a name or contact column', () => {
    expect(() => validateMapping(['Name'], {})).toThrow(/at least one column/);
    expect(() => validateMapping(['City'], { city: 'City' })).toThrow(/contact column/);
    expect(() =>
      validateMapping(['Name', 'Email'], { full_name: 'Missing' }),
    ).toThrow(/not in the CSV/);
    expect(() =>
      validateMapping(['Name', 'Email'], { full_name: 'Name', email: 'Name' }),
    ).toThrow(/more than once/);
  });
});

describe('row normalization', () => {
  const parsed = parseCsv(
    [
      'Name,Email,Phone,Language,RSVP,Country,City,External ID,Note',
      'Ada,ada@example.test,+1 (555) 010-0000,DE,yes,USA,Yerevan,ext-1,front row',
      ',bad-address,,en,no,,,ext-2,',
      'Bob,bob@example.test,,es,maybe,AM,,ext-3,',
    ].join('\n'),
  );
  const options = {
    mapping: {
      full_name: 'Name',
      email: 'Email',
      phone: 'Phone',
      locale: 'Language',
      rsvp_status: 'RSVP',
      country_code: 'Country',
      city: 'City',
      external_id: 'External ID',
      note: 'Note',
    },
    defaultRsvpStatus: 'going' as const,
    enabledLocales: ['en', 'es', 'ru'],
    fallbackLocale: 'en',
  };

  it('normalizes values, falls back explicitly and reports invalid rows', () => {
    const rows = normalizeImportRows(parsed, options);
    expect(rows[0].errors).toEqual([]);
    expect(rows[0].values).toMatchObject({
      fullName: 'Ada',
      email: 'ada@example.test',
      phone: '+1 (555) 010-0000',
      locale: 'en',
      rsvpStatus: 'going',
      externalId: 'ext-1',
      note: 'front row',
      countryCode: null,
      city: 'Yerevan',
    });
    expect(rows[0].warnings.join(' ')).toMatch(/not enabled|not ISO/);
    expect(rows[1].errors.length).toBeGreaterThan(0);
    expect(rows[1].values.locale).toBe('en');
    expect(rows[2].values.rsvpStatus).toBe('maybe');
    expect(rows[2].values.locale).toBe('es');
  });

  it('combines first and last name and treats a short phone as no identity', () => {
    const nameParsed = parseCsv('First,Last,Email\nAda,Lovelace,\n');
    const rows = normalizeImportRows(nameParsed, {
      mapping: { first_name: 'First', last_name: 'Last' },
      defaultRsvpStatus: 'maybe',
      enabledLocales: ['en'],
      fallbackLocale: 'en',
    });
    expect(rows[0].values.fullName).toBe('Ada Lovelace');
    expect(rows[0].values.rsvpStatus).toBe('maybe');
    expect(rows[0].errors).toEqual([]);
    expect(phoneKey('1234')).toBeNull();
    expect(phoneKey('+1 (555) 010-0000')).toBe('15550100000');
  });

  it('warns when full name is mapped together with first and last name', () => {
    const mixed = parseCsv('Name,First,Last,Email\nAda Lovelace,Ada,Lovelace,ada@example.test\n');
    const validated = validateMapping(mixed.headers, {
      full_name: 'Name',
      first_name: 'First',
      last_name: 'Last',
      email: 'Email',
    });
    expect(validated.warnings.join(' ')).toMatch(/ignored/);
  });
});
