import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { getToken } from '@/lib/token-store';

const BUCKET = 'queue-covers';
const MAX_WIDTH = 1600;
const JPEG_QUALITY = 0.8;

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Pick an image from the library, resize/compress it and upload it to the
 * public `queue-covers` bucket under the user's own folder (storage RLS
 * requires the first path segment to be the uploader's id).
 *
 * The upload talks to the Storage REST API directly with the backend-issued
 * token. supabase-js `storage` would use the seeded auth session, which is
 * unreliable here: GoTrue rejects backend JWTs on `auth/v1/user`, which can
 * wipe the seeded session and downgrade the request to the anon key.
 *
 * Returns the public URL, or null when the user cancelled.
 */
export async function pickAndUploadCover(userId: string): Promise<string | null> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Missing Supabase env vars');
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 1,
  });
  if (result.canceled || !result.assets?.[0]) return null;

  const manipulated = await ImageManipulator.manipulate(result.assets[0].uri)
    .resize({ width: MAX_WIDTH })
    .renderAsync();
  const saved = await manipulated.saveAsync({
    compress: JPEG_QUALITY,
    format: SaveFormat.JPEG,
  });

  const data =
    Platform.OS === 'web'
      ? await (await fetch(saved.uri)).arrayBuffer()
      : await new File(saved.uri).arrayBuffer();

  const token = await getToken();
  if (!token) throw new Error('Not signed in');

  const path = `${userId}/${Date.now()}.jpg`;
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`,
      'content-type': 'image/jpeg',
    },
    body: data,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(text || `Upload failed (${response.status})`);
  }

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
}
