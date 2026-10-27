import { useLocalSearchParams } from 'expo-router';
import PlatformAdminPage from '@/components/platform-admin-page';
import { isAdminSection } from '@/lib/admin-routes';
import NotFoundScreen from '@/app/+not-found';
export default function AdminSectionPage() {
  const { section } = useLocalSearchParams<{ section: string }>();
  return isAdminSection(section) && section !== 'overview' ? (
    <PlatformAdminPage section={section} />
  ) : (
    <NotFoundScreen />
  );
}
