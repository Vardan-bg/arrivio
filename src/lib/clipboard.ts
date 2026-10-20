import * as Clipboard from 'expo-clipboard';

/** Copy text to the clipboard; returns false when the platform rejects it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await Clipboard.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}
