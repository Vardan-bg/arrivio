import { Platform } from 'react-native';

import { SUPABASE_URL } from '@/lib/supabase-url';
import { getToken } from '@/lib/token-store';

const BUCKET = 'queue-covers';
const MAX_WIDTH = 1600;
const JPEG_QUALITY = 0.8;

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
 * Downscale/compress a web upload before it reaches Storage. The native path
 * already runs ImageManipulator; the browser path previously uploaded the
 * original file, which could be many megabytes. Covers are displayed through
 * `EntityCover`'s on-demand render variants, so one capped source is enough.
 */
async function prepareWebCover(data: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return data;
  try {
    const bitmap = await createImageBitmap(data);
    const scale = Math.min(1, MAX_WIDTH / bitmap.width);
    if (scale >= 1 && data.size <= 400_000) {
      bitmap.close();
      return data;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return data;
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, data.type === 'image/png' ? 'image/png' : 'image/jpeg', JPEG_QUALITY),
    );
    return blob ?? data;
  } catch {
    return data;
  }
}
export async function uploadCoverData(
  data: Blob | ArrayBuffer,
  userId: string,
  contentType = 'image/jpeg',
): Promise<string> {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    throw new Error('Missing Supabase env vars');
  }
  let payload: Blob | ArrayBuffer = data;
  let payloadType = contentType;
  if (Platform.OS === 'web' && data instanceof Blob) {
    const prepared = await prepareWebCover(data);
    if (prepared !== data) {
      payload = prepared;
      payloadType = prepared.type || contentType;
    }
  }

  const ext = payloadType.includes('png') ? 'png' : payloadType.includes('webp') ? 'webp' : 'jpg';
  const token = await getToken();
  if (!token) throw new Error('Not signed in');

  const path = `${userId}/${Date.now()}.${ext}`;
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      authorization: `Bearer ${token}`,
      'content-type': payloadType,
    },
    body: payload,
  });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(text || `Upload failed (${response.status})`);
  }

  return `${SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${path}`;
}
