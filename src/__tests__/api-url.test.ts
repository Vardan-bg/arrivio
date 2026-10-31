import { resolveApiUrl, websocketUrl } from '@/lib/api-url';

describe('resolveApiUrl', () => {
  it('uses the configured origin and strips trailing slashes', () => {
    expect(resolveApiUrl('https://api.attnd.io/')).toBe('https://api.attnd.io');
    expect(resolveApiUrl('http://localhost:3000')).toBe('http://localhost:3000');
  });

  it('fails closed when the origin is missing', () => {
    expect(() => resolveApiUrl('', null)).toThrow(/EXPO_PUBLIC_API_URL is required/);
    expect(() => resolveApiUrl(undefined, null)).toThrow(/EXPO_PUBLIC_API_URL is required/);
    expect(() => resolveApiUrl('   ', null)).toThrow(/EXPO_PUBLIC_API_URL is required/);
  });

  it('uses the page origin in dev web served by the same host proxy', () => {
    expect(resolveApiUrl('https://api.attnd.io', 'https://attnd.io')).toBe('https://attnd.io');
    expect(resolveApiUrl(undefined, 'https://pc.tail45dfdb.ts.net')).toBe(
      'https://pc.tail45dfdb.ts.net',
    );
  });
});

describe('websocketUrl', () => {
  it('maps https to wss and http to ws', () => {
    expect(websocketUrl('https://api.attnd.io')).toBe('wss://api.attnd.io/ws');
    expect(websocketUrl('http://127.0.0.1:3001')).toBe('ws://127.0.0.1:3001/ws');
  });
});
