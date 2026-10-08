import { Stack } from 'expo-router';

import { HeaderLeft } from '@/components/header-left';
import { HeaderRight } from '@/components/header-right';

/**
 * The public event/RSVP page lives outside `(app)` (guests can open the link
 * without signing in), so it has no app header by default. This Stack gives it
 * the same header + themed scene background as the rest of the app.
 */
export default function AttendanceLayout() {
  return (
    <Stack
      screenOptions={{
        headerRight: () => <HeaderRight />,
        headerLeft: () => <HeaderLeft />,
      }}
    />
  );
}
