import { AnalyticsReport } from '@/components/analytics-report';

/**
 * Account report (G6): every queue this account owns, including direct-link
 * queues without an organization. Personal queues have no organization page
 * of their own to host analytics, so the account is the report scope.
 */
export default function AccountAnalyticsScreen() {
  return <AnalyticsReport edges={['left', 'right']} />;
}
