import {
  isActiveRegistration,
  showRegistrationCredentials,
} from '@/lib/attendance-registration-view';

describe('attendance registration view', () => {
  it('treats only cancelled as inactive', () => {
    expect(isActiveRegistration('going')).toBe(true);
    expect(isActiveRegistration('maybe')).toBe(true);
    expect(isActiveRegistration('waitlisted')).toBe(true);
    expect(isActiveRegistration('cancelled')).toBe(false);
    expect(isActiveRegistration(null)).toBe(true);
  });

  it('hides QR and recovery credentials for a cancelled registration', () => {
    expect(showRegistrationCredentials(true, 'going')).toBe(true);
    expect(showRegistrationCredentials(true, 'cancelled')).toBe(false);
    expect(showRegistrationCredentials(false, 'going')).toBe(false);
  });
});
