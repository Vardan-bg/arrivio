import { Platform } from 'react-native';
import { uploadCoverData } from '@/lib/upload-image';

jest.mock('@/lib/supabase-url', () => ({ SUPABASE_URL: 'https://storage.example' }));
jest.mock('@/lib/token-store', () => ({ getToken: jest.fn(async () => 'test-token') }));

const originalOS = Platform.OS;
const originalKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalBitmap = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap');
const originalFetch = globalThis.fetch;
const bitmap = { width: 3200, height: 1800, close: jest.fn() };
const context = { drawImage: jest.fn() };
const canvas = { width: 0, height: 0, getContext: () => context, toBlob: jest.fn() };
let upload: typeof uploadCoverData;

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'web';
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-key';
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: jest.fn(async () => bitmap) });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => canvas } });
  globalThis.fetch = jest.fn(async () => ({ ok: true })) as unknown as typeof fetch;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    upload = require('@/lib/upload-image').uploadCoverData;
  });
});

afterEach(() => {
  Platform.OS = originalOS;
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = originalKey;
  for (const [key, descriptor] of [['document', originalDocument], ['createImageBitmap', originalBitmap]] as const) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

it.each(['image/jpeg', 'image/png'])('caps web uploads and preserves %s encoding', async (type) => {
  const original = new Blob(['original'], { type });
  const prepared = new Blob(['resized'], { type });
  canvas.toBlob.mockImplementation((done: (value: Blob) => void) => done(prepared));
  const url = await upload(original, 'owner', type);
  expect(canvas.width).toBe(1600);
  expect(canvas.height).toBe(900);
  expect(bitmap.close).toHaveBeenCalledTimes(1);
  expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), type, 0.8);
  expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: prepared, headers: expect.objectContaining({ 'content-type': type }) }));
  expect(url.endsWith(type === 'image/png' ? '.png' : '.jpg')).toBe(true);
});

it('uploads the original when the browser decoder fails', async () => {
  jest.mocked(createImageBitmap).mockRejectedValueOnce(new Error('unsupported'));
  const original = new Blob(['original'], { type: 'image/webp' });
  await upload(original, 'owner', 'image/webp');
  expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ body: original, headers: expect.objectContaining({ 'content-type': 'image/webp' }) }));
});
