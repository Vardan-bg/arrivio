import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';

export type UserLocation = {
  country: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
  source: 'gps' | 'manual' | 'default';
};

const DEFAULT_LOCATION: UserLocation = {
  country: 'Armenia',
  city: 'Yerevan',
  latitude: 40.1792,
  longitude: 44.4991,
  source: 'default',
};

const STORAGE_KEY = '@arrivio/manual_location';

type LocationContextValue = {
  location: UserLocation;
  locating: boolean;
  setManualLocation: (country: string, city: string) => void;
  detectLocation: () => Promise<void>;
};

const LocationContext = createContext<LocationContextValue | null>(null);

export function LocationProvider({ children }: PropsWithChildren) {
  const [location, setLocation] = useState<UserLocation>(DEFAULT_LOCATION);
  const [locating, setLocating] = useState(true);

  const detectLocation = useCallback(async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocation((prev) => (prev.source === 'manual' ? prev : DEFAULT_LOCATION));
        setLocating(false);
        return;
      }
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const { latitude, longitude } = pos.coords;
      let country = DEFAULT_LOCATION.country;
      let city = DEFAULT_LOCATION.city;
      try {
        const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
        if (place?.country) country = place.country;
        if (place?.city) city = place.city;
        else if (place?.region) city = place.region;
      } catch {}
      setLocation({ country, city, latitude, longitude, source: 'gps' });
    } catch {
      setLocation((prev) => (prev.source === 'manual' ? prev : DEFAULT_LOCATION));
    }
    setLocating(false);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const saved = await AsyncStorage.getItem(STORAGE_KEY);
        if (saved) {
          const parsed = JSON.parse(saved);
          setLocation({
            country: parsed.country,
            city: parsed.city,
            latitude: parsed.latitude ?? null,
            longitude: parsed.longitude ?? null,
            source: 'manual',
          });
          setLocating(false);
          return;
        }
      } catch {}
      detectLocation();
    })();
  }, [detectLocation]);

  const setManualLocation = useCallback((country: string, city: string) => {
    const loc: UserLocation = { country, city, latitude: null, longitude: null, source: 'manual' };
    setLocation(loc);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(loc)).catch(() => {});
  }, []);

  return (
    <LocationContext.Provider value={{ location, locating, setManualLocation, detectLocation }}>
      {children}
    </LocationContext.Provider>
  );
}

export function useLocation() {
  const ctx = useContext(LocationContext);
  if (!ctx) throw new Error('useLocation must be used within LocationProvider');
  return ctx;
}
