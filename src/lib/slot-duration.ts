export const DEFAULT_SLOT_DURATION = 30;

/** Existing schedules may use any whole-minute duration, including 12 minutes. */
export function validSlotDuration(text: string): boolean {
  return /^\d+$/.test(text.trim()) && Number.isSafeInteger(Number(text)) && Number(text) >= 5;
}
