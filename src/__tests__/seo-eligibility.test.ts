import { eventIndexable, organizationIndexable, queueIndexable } from '@/lib/seo/eligibility';

const org = { status: 'confirmed', is_indexable: true };
const queue = {
  mode: 'booking',
  status: 'active',
  visibility: 'listed',
  is_indexable: true,
  organizations: org,
};

describe('effective search eligibility', () => {
  it('never indexes attendance as a service or booking as an event', () => {
    expect(queueIndexable({ ...queue, mode: 'attendance' })).toBe(false);
    expect(queueIndexable({ ...queue, mode: 'queue' })).toBe(true);
    expect(eventIndexable({ status: 'active', queues: queue })).toBe(false);
    expect(eventIndexable({ status: 'active', queues: { ...queue, mode: 'attendance' } })).toBe(
      true,
    );
  });
  it('keeps runtime event metadata within the same export horizon', () => {
    const now = Date.parse('2026-10-20T10:00:00Z');
    expect(
      eventIndexable(
        {
          status: 'active',
          starts_at: '2027-10-20T10:00:00Z',
          ends_at: '2027-10-20T11:00:00Z',
          queues: { ...queue, mode: 'attendance' },
        },
        now,
      ),
    ).toBe(false);
    expect(
      eventIndexable(
        {
          status: 'closed',
          starts_at: '2026-11-01T10:00:00Z',
          ends_at: '2026-11-01T11:00:00Z',
          queues: { ...queue, mode: 'attendance' },
        },
        now,
      ),
    ).toBe(true);
  });
  it('requires an explicitly indexable confirmed organization', () => {
    for (const status of ['draft', 'pending', 'rejected', 'confirmed', null, undefined]) {
      for (const flag of [true, false, null, undefined]) {
        expect(organizationIndexable({ status, is_indexable: flag })).toBe(
          status === 'confirmed' && flag === true,
        );
      }
    }
  });
  it('requires every queue and parent condition', () => {
    for (const status of ['active', 'paused', 'closed', null]) {
      for (const visibility of ['listed', 'unlisted', null]) {
        for (const flag of [true, false]) {
          for (const parentStatus of ['confirmed', 'draft', 'pending', 'rejected']) {
            for (const parentFlag of [true, false]) {
              const organizations = { status: parentStatus, is_indexable: parentFlag };
              expect(
                queueIndexable({
                  mode: 'booking',
                  status,
                  visibility,
                  is_indexable: flag,
                  organizations,
                }),
              ).toBe(
                status === 'active' &&
                  visibility === 'listed' &&
                  flag &&
                  parentStatus === 'confirmed' &&
                  parentFlag,
              );
            }
          }
        }
      }
    }
    expect(queueIndexable({ ...queue, organizations: null })).toBe(false);
    expect(queueIndexable(null)).toBe(false);
    expect(organizationIndexable(null)).toBe(false);
  });
});
