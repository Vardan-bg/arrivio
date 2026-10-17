import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/textTranslate', () => ({ translateTexts: vi.fn() }));

import { auth, cleanupFixture, closeApp, createUser, getApp, fixtureToken } from './helpers';
import { translateTexts } from '../src/lib/textTranslate';

const mockedTranslate = vi.mocked(translateTexts);

const ids = { orgIds: [] as string[], queueIds: [] as string[], userIds: [] as string[] };

describe('POST /api/translate/text', () => {
  let token = '';

  beforeAll(async () => {
    await getApp();
    const user = await createUser(`txt-${Date.now()}@arrivio.test`);
    ids.userIds.push(user.id);
    token = fixtureToken(user.email);
  });

  afterAll(async () => {
    await cleanupFixture(ids);
    await closeApp();
  });

  it('requires auth', async () => {
    const app = await getApp();
    const res = await app.inject({
      method: 'POST',
      url: '/api/translate/text',
      payload: { texts: ['Hello'], to: 'hy' },
    });
    expect(res.statusCode).toBe(401);
  });

  it('returns the chain output and the provider', async () => {
    const app = await getApp();
    mockedTranslate.mockResolvedValueOnce({
      values: ['Բարև'],
      provider: 'google',
      model: 'translate-api',
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/translate/text',
      headers: auth(token),
      payload: { texts: ['Hello'], to: 'hy' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ texts: ['Բարև'], provider: 'google' });
    expect(mockedTranslate).toHaveBeenCalledWith(['Hello'], 'en', 'hy', expect.anything());
  });

  it('503s when no text API is configured', async () => {
    const app = await getApp();
    mockedTranslate.mockResolvedValueOnce(null);
    const res = await app.inject({
      method: 'POST',
      url: '/api/translate/text',
      headers: auth(token),
      payload: { texts: ['Hello'], to: 'hy' },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'text_translate_not_configured' });
  });

  it('502s when every configured provider fails', async () => {
    const app = await getApp();
    mockedTranslate.mockRejectedValueOnce(new Error('google: HTTP 500'));
    const res = await app.inject({
      method: 'POST',
      url: '/api/translate/text',
      headers: auth(token),
      payload: { texts: ['Hello'], to: 'hy' },
    });
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: 'translate_failed' });
  });

  it('validates the payload', async () => {
    const app = await getApp();
    const empty = await app.inject({
      method: 'POST',
      url: '/api/translate/text',
      headers: auth(token),
      payload: { texts: [], to: 'hy' },
    });
    expect(empty.statusCode).toBe(400);

    const missingTo = await app.inject({
      method: 'POST',
      url: '/api/translate/text',
      headers: auth(token),
      payload: { texts: ['Hello'] },
    });
    expect(missingTo.statusCode).toBe(400);
    expect(missingTo.json()).toEqual({ error: 'to_required' });
  });
});
