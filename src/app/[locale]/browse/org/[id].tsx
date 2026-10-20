import { Redirect, useLocalSearchParams } from 'expo-router';
import { NoIndexHead } from '@/components/no-index-head';
import { lhref } from '@/lib/i18n/href';

/** Retired catalog address. The organization profile owns its services and FAQ. */
export default function LegacyOrganizationCatalog() {
  const { id, locale = 'en' } = useLocalSearchParams<{ id: string; locale: string }>();
  return (
    <>
      <NoIndexHead />
      <Redirect href={`${lhref('/org/', locale)}${id}` as never} />
    </>
  );
}
