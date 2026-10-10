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
  // Loaded lazily: these native modules are missing from older dev-client
  // binaries, and a top-level import would crash every screen that renders
  // the cover picker (the error is surfaced in the picker UI instead).
  const ImagePicker = await import('expo-image-picker');
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');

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

  let data: ArrayBuffer;
  if (Platform.OS === 'web') {
    data = await (await fetch(saved.uri)).arrayBuffer();
  } else {
    const { File } = await import('expo-file-system');
    data = await new File(saved.uri).arrayBuffer();
  }

  return uploadCoverData(data, userId, 'image/jpeg');
}

/**
 * Upload already-prepared image bytes to the public `queue-covers` bucket.
 * Shared by the native picker and the web file/drag-drop control.
 */
export async function uploadCoverData(
  data: Blob | ArrayBuffer,
  userId: string,
  contentType = 'image/jpeg',
): Promise<string> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Missing Supabase env vars');
  }
  const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
  const token = await getToken();
  if (!token) throw new Error('Not signed in');

  const path = `${userId}/${Date.now()}.${ext}`;
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`,
      'content-type': contentType,
    },
    body: data,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(text || `Upload failed (${response.status})`);
  }

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
}
