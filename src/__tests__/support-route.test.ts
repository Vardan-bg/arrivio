import { supportEnabledOnRoute } from '@/lib/support-route';

it.each([
  '/en/operator',
  '/hy/operator/queues/id/attendance',
  '/en/monitor/id',
  '/en/monitor/id/printer',
  '/en/queues/id/operator/sign-in',
  '/es/operator/sign-in',
  '/en/monitor/id/sign-in',
  '/en/embed/event',
  '/hy/embed/event',
])('suppresses support on %s', (path) => {
  expect(supportEnabledOnRoute(path)).toBe(false);
});
it.each(['/en', '/es/owner/queues/id/operators', '/en/account', '/en/events/id'])(
  'keeps support on %s',
  (path) => {
    expect(supportEnabledOnRoute(path)).toBe(true);
  },
);
