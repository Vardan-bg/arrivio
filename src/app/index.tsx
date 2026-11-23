import { lhref } from '@/lib/i18n/href';
import { Redirect } from 'expo-router';
import { Platform } from 'react-native';

export default function Index() {
  // The web root is the public site; send it to the default locale (static
  // export cannot detect the visitor's language at build time).
  if (Platform.OS === 'web') return <Redirect href={'/en/' as never} />;
  return <Redirect href={`${lhref('')}` as never} />;
}
