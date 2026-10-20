import type { TFunction } from 'i18next';
import type { AttendancePageContext } from '@/components/attendance-page-renderer';
import type { DiscoveryFact } from '@/lib/discoverability';
import { localizedDiscoveryAnswers } from '@/lib/discovery-answers';

/** Read only the event's public fields, including for an unlisted or past date. */
export function attendancePageAnswers(
  context: AttendancePageContext,
  locale: string,
  t: TFunction,
) {
  const facts: DiscoveryFact[] = [];
  const add = (key: DiscoveryFact['key'], value: string | null | undefined) => {
    if (value?.trim())
      facts.push({ key, value: value.trim(), source: 'organizer', sourceLocale: locale });
  };
  add('location', context.venue);
  add('organizer', context.organizer);
  if (context.isPaid === false) add('price', '0');
  else if (
    context.isPaid === true &&
    context.ticketPrice != null &&
    Number.isFinite(context.ticketPrice) &&
    context.ticketPrice >= 0 &&
    /^[A-Z]{3}$/.test(context.currency ?? '')
  )
    add('price', `${context.ticketPrice} ${context.currency}`);
  const start = Date.parse(context.startsAt ?? '');
  const end = Date.parse(context.endsAt ?? '');
  if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
    add('startsAt', new Date(start).toISOString());
    add('endsAt', new Date(end).toISOString());
    add('timezone', context.timezone || 'UTC');
  }
  add('status', context.status);
  return localizedDiscoveryAnswers({ locale, facts }, t);
}
