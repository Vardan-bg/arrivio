import { useAuth } from '@/contexts/auth';
import PlatformAdminPage from '@/components/platform-admin-page';
import AdminOrgReview from '@/components/admin-org-review';
export default function OrganizationReviewPage() {
  const { profile } = useAuth();
  return profile?.is_admin ? <PlatformAdminPage section="orgs" /> : <AdminOrgReview />;
}
