/** Workspace-only REST adapter. Never include remote bodies or credentials in errors. */
export type CrispCredentials = { websiteId: string; identifier: string; key: string };
export type CrispRecord = Record<string, unknown>;
export class CrispRequestError extends Error {
  constructor(readonly status: number | null) {
    super(status === null ? 'crisp_request_failed' : `crisp_http_${status}`);
  }
}
export const isRecord = (value: unknown): value is CrispRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

export function createCrispClient(credentials: CrispCredentials, fetchImpl = fetch) {
  if (
    !/^[a-f0-9-]{36}$/i.test(credentials.websiteId) ||
    !credentials.identifier ||
    !credentials.key
  )
    throw new Error('crisp_credentials_missing');
  const base = `https://api.crisp.chat/v1/website/${credentials.websiteId}`;
  const sessionPath = (session: string) => {
    if (!/^session_[a-zA-Z0-9-]{1,100}$/.test(session)) throw new Error('crisp_invalid_session');
    return `/conversation/${encodeURIComponent(session)}`;
  };
  async function request(path: string, body?: unknown, missingAllowed = false): Promise<unknown> {
    try {
      const response = await fetchImpl(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${credentials.identifier}:${credentials.key}`).toString('base64')}`,
          'X-Crisp-Tier': 'website',
          'Content-Type': 'application/json',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (response.status === 404 && missingAllowed) return null;
      if (!response.ok) throw new CrispRequestError(response.status);
      // A send acknowledgement is not proof of delivery; callers must reconcile it.
      if (body !== undefined) return null;
      const envelope: unknown = await response.json();
      if (!isRecord(envelope) || envelope.error !== false || !('data' in envelope))
        throw new Error('crisp_invalid_response');
      return envelope.data;
    } catch (error) {
      if (error instanceof CrispRequestError) throw error;
      throw new Error('crisp_request_failed');
    }
  }
  const record = (value: unknown) => {
    if (!isRecord(value)) throw new Error('crisp_invalid_response');
    return value;
  };
  return {
    async getWebsite() {
      return record(await request(''));
    },
    async getConversation(session: string) {
      return record(await request(sessionPath(session)));
    },
    async getSessionData(session: string) {
      const meta = record(await request(sessionPath(session) + '/meta'));
      return isRecord(meta.data) ? meta.data : {};
    },
    async getMessages(session: string) {
      const value = await request(sessionPath(session) + '/messages');
      if (!Array.isArray(value) || !value.every(isRecord))
        throw new Error('crisp_invalid_response');
      return value as CrispRecord[];
    },
    async getMessage(session: string, fingerprint: number) {
      if (!Number.isSafeInteger(fingerprint) || fingerprint < 0)
        throw new Error('crisp_invalid_fingerprint');
      const value = await request(
        sessionPath(session) + `/message/${fingerprint}`,
        undefined,
        true,
      );
      return value === null ? null : record(value);
    },
    async sendMessage(
      session: string,
      input: { content: string; fingerprint: number; eventKey: string },
    ) {
      if (
        !input.content ||
        input.content.length > 12000 ||
        !Number.isSafeInteger(input.fingerprint) ||
        input.fingerprint < 0
      )
        throw new Error('crisp_invalid_message');
      await request(sessionPath(session) + '/message', {
        type: 'text',
        from: 'operator',
        origin: 'chat',
        automated: true,
        content: input.content,
        fingerprint: input.fingerprint,
        user: { nickname: 'attnd.io assistant' },
        // Crisp property values allow at most 60 characters; keep the full event key in our DB.
        properties: { 'attndio-bot': 'support-v1', 'attndio-event': input.eventKey.slice(0, 60) },
      });
    },
  };
}

export type CrispClient = ReturnType<typeof createCrispClient>;
