import { organizationIndexable, queueIndexable } from '@/lib/seo/eligibility';

const org = { status: 'confirmed', is_indexable: true };
const queue = { status: 'active', visibility: 'listed', is_indexable: true, organizations: org };

describe('effective search eligibility', () => {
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
                queueIndexable({ status, visibility, is_indexable: flag, organizations }),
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
