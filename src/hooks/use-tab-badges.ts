import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useAuth } from '@/contexts/auth';
import { getMyPlaces } from '@/lib/api/places';

/** Background poll cadence while a customer tab bar is mounted. */
const REFRESH_MS = 30_000;

export type TabBadges = { places: boolean; alerts: boolean };

const NONE: TabBadges = { places: false, alerts: false };

/**
 * Dots for the customer tab bar.
 *
 * - **My places** lights up for a non-archived booking ticket.
 * - **Alerts** lights up for a non-expired freed-slot alert: a waiting watch
 *   whose range has not ended, or a live offer that can still be claimed.
 *
 * Both come from the same aggregate read, so the two dots cannot disagree and
 * a past/missed entity never leaves an indicator behind. A failed read hides
 * the dots instead of surfacing an error on every route.
 */
export function useTabBadges(enabled: { places?: boolean; alerts?: boolean }): TabBadges {
  const { user } = useAuth();
  const userId = user?.id;
  const wantPlaces = enabled.places === true;
  const wantAlerts = enabled.alerts === true;
  const [state, setState] = useState<{ userId: string | null; badges: TabBadges }>({
    userId: null,
    badges: NONE,
  });

  useEffect(() => {
    if (!userId || (!wantPlaces && !wantAlerts)) return;
    const uid = userId;
    let cancelled = false;

    async function check() {
      try {
        const places = await getMyPlaces();
        if (cancelled) return;
        const now = Date.now();
        const badges: TabBadges = {
          places: places.some((place) => place.kind === 'booking' && !place.archived),
          alerts: places.some((place) => {
            if (place.kind !== 'watch') return false;
            const liveOffer =
              place.offer != null && new Date(place.offer.expiresAt).getTime() > now;
            const activeWatch =
              !place.watch?.missed &&
              place.endsAt != null &&
              new Date(place.endsAt).getTime() > now;
            return liveOffer || activeWatch;
          }),
        };
        setState({ userId: uid, badges });
      } catch {
        if (!cancelled) setState({ userId: uid, badges: NONE });
      }
    }

    void check();
    const timer = setInterval(() => void check(), REFRESH_MS);
    const subscription = AppState.addEventListener('change', (appState) => {
      if (appState === 'active') void check();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      subscription.remove();
    };
  }, [userId, wantPlaces, wantAlerts]);

  const badges = userId != null && state.userId === userId ? state.badges : NONE;
  return {
    places: wantPlaces && badges.places,
    alerts: wantAlerts && badges.alerts,
  };
}
