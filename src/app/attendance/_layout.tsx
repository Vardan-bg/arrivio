import { Fragment } from 'react';
import { Stack } from 'expo-router';

import { HeaderLeft } from '@/components/header-left';
import { HeaderRight } from '@/components/header-right';
import { NoIndexHead } from '@/components/no-index-head';

/**
 * The public event/RSVP page lives outside `(app)` (guests can open the link
 * without signing in). It is a noindex duplicate of the SEO `/events/[id]` page,
 * so crawlers are told not to index it. This Stack gives it the same header +
 * themed scene background as the rest of the app.
 */
export default function AttendanceLayout() {
  return (
    <Fragment>
      <NoIndexHead />
      <Stack
        screenOptions={{
          headerRight: () => <HeaderRight />,
          headerLeft: () => <HeaderLeft />,
        }}
      />
    </Fragment>
  );
}
