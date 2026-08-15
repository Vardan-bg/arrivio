import AsyncStorage from '@react-native-async-storage/async-storage';

export type PendingBooking = {
  queueId: string;
  userId: string;
  orgId: string;
  ticketPrice: number;
  currency: string;
  assignmentId?: string | null;
  slotStart?: string | null;
  slotEnd?: string | null;
};

const STORAGE_KEY = 'vpos_pending_booking';

export async function savePendingBooking(booking: PendingBooking): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(booking));
}

export async function loadPendingBooking(): Promise<PendingBooking | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as PendingBooking) : null;
  } catch {
    return null;
  }
}

export async function clearPendingBooking(): Promise<void> {
  await AsyncStorage.removeItem(STORAGE_KEY);
}
