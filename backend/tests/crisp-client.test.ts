import { describe, expect, it, vi } from 'vitest';
import { createCrispClient } from '../src/lib/crisp-client';

const credentials = {
  websiteId: '00000000-0000-0000-0000-000000000001',
  identifier: 'private-id',
  key: 'private-key',
};
const session = 'session_test';
const ok = (data: unknown) => new Response(JSON.stringify({ error: false, data }));
describe('website-only Crisp transport', () => {
  it('uses Basic website authentication, fixed HTTPS origin, timeouts and no redirects', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(ok({ state: 'pending' }));
    await createCrispClient(credentials, fetcher).getConversation(session);
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe(
      `https://api.crisp.chat/v1/website/${credentials.websiteId}/conversation/${session}`,
    );
    expect(options).toMatchObject({
      redirect: 'error',
      headers: {
        'X-Crisp-Tier': 'website',
        Authorization: `Basic ${Buffer.from('private-id:private-key').toString('base64')}`,
      },
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
  });
  it('freezes numeric fingerprint and self markers in automated operator messages', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 202 }));
    await createCrispClient(credentials, fetcher).sendMessage(session, {
      content: 'Reviewed answer',
      fingerprint: 1234,
      eventKey: 'event',
    });
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toMatchObject({
      type: 'text',
      from: 'operator',
      origin: 'chat',
      automated: true,
      fingerprint: 1234,
      user: { nickname: 'attnd.io assistant' },
      properties: { 'attndio-bot': 'support-v1', 'attndio-event': 'event' },
    });
    // Crisp rejects property names containing underscores, even for otherwise valid messages.
    const properties = JSON.parse(String(fetcher.mock.calls[0][1]?.body)).properties;
    expect(Object.keys(properties).every((name) => /^[a-z0-9-]+$/.test(name))).toBe(true);
  });
  it('validates response structure and treats only single-message 404 as missing', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(ok('wrong'))
      .mockResolvedValueOnce(ok([{ content: 'yes' }]))
      .mockResolvedValueOnce(ok({ content: 'one' }));
    const client = createCrispClient(credentials, fetcher);
    expect(await client.getMessage(session, 1)).toBeNull();
    await expect(client.getMessages(session)).rejects.toThrow('crisp_invalid_response');
    expect(await client.getMessages(session)).toEqual([{ content: 'yes' }]);
    expect(await client.getMessage(session, 1)).toEqual({ content: 'one' });
  });
  it('keeps hash markers within Crisp’s 60-character property value limit', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 202 }));
    await createCrispClient(credentials, fetcher).sendMessage(session, {
      content: 'Reviewed answer',
      fingerprint: 1234,
      eventKey: 'f'.repeat(64),
    });
    const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body));
    expect(body.properties['attndio-event']).toHaveLength(60);
  });
  it('never exposes upstream error bodies or thrown request details', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('private-key visitor message', { status: 403 }))
      .mockRejectedValueOnce(new Error('private-key full request body'));
    const client = createCrispClient(credentials, fetcher);
    await expect(client.getWebsite()).rejects.toThrow(/^crisp_http_403$/);
    await expect(client.getWebsite()).rejects.toThrow(/^crisp_request_failed$/);
  });
  it('rejects path injection and invalid fingerprints before issuing requests', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const client = createCrispClient(credentials, fetcher);
    await expect(client.getMessages('../other')).rejects.toThrow();
    await expect(client.getMessage(session, NaN)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
