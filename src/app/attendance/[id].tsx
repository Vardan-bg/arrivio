import { Redirect, useLocalSearchParams } from 'expo-router';

import { lhref } from '@/lib/i18n/href';

/**
 * Legacy public event path (`/attendance/:id`). The canonical page is now
 * `/{locale}/events/:id`; this forwards old deep links (share links, history)
 * while preserving RSVP-management query params.
 */
export default function AttendanceRedirect() {
  const params = useLocalSearchParams<Record<string, string>>();
  const id = params.id;
  const query = new URLSearchParams();
  for (const key of ['registrationId', 'manageToken']) {
    if (params[key]) query.set(key, params[key]);
  }
  const suffix = query.toString() ? `?${query.toString()}` : '';
  return <Redirect href={`${lhref(`/events/${id ?? ''}`)}${suffix}` as never} />;
}
