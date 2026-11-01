import { Redirect } from 'expo-router';

import { lhref } from '@/lib/i18n/href';

/**
 * There is no separate user dashboard: the signed-in home (`/{locale}`) is the
 * Browse/My places surface. This route exists so old `/user` links land there
 * instead of a 404.
 */
export default function UserIndex() {
  return <Redirect href={lhref('/') as never} />;
}
