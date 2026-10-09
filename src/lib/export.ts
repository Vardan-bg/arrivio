import { Platform, Share } from 'react-native';

/**
 * Hand a generated CSV to the user. Web downloads it; native opens the share
 * sheet with the text (no extra dependency — `Share` ships with React Native).
 */
export async function shareCsv(filename: string, csv: string, title: string): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    return;
  }
  await Share.share({ message: csv, title });
}
