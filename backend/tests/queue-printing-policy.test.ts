import Fastify, { type FastifyRequest } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const mockDb = vi.hoisted(() => {
  const inserted: Record<string, unknown>[] = [];
  const sql = Object.assign(vi.fn(), { begin: vi.fn() });
  return { inserted, sql };
});
vi.mock('../src/db', () => ({ sql: mockDb.sql }));
vi.mock('../src/lib/orgs', () => ({ isAdmin: async () => true, getOrgRole: async () => 'owner' }));
vi.mock('../src/lib/attendance', () => ({
  prepareOccurrences: () => ({ ok: true, items: [] }),
  insertOccurrences: vi.fn(),
}));
vi.mock('../src/shared/attendance-page', () => ({ cloneAttendancePage: vi.fn() }));

import { queueRoutes } from '../src/routes/queues';

let app: ReturnType<typeof Fastify>;
beforeEach(async () => {
  mockDb.inserted.length = 0;
  mockDb.sql.mockReset().mockImplementation(async (parts: unknown, ...values: unknown[]) => {
    if (!Array.isArray(parts)) return parts;
    const query = parts.join('?');
    if (query.includes('insert into queues ')) {
      mockDb.inserted.push((await values[0]) as Record<string, unknown>);
      return [{ id: 'q1' }];
    }
    if (query.includes('from queues_with_content')) return [{ id: 'q1', ...mockDb.inserted[0] }];
    return [];
  });
  mockDb.sql.begin.mockImplementation(async (callback: (sql: typeof mockDb.sql) => unknown) =>
    callback(mockDb.sql),
  );
  app = Fastify();
  app.decorate('requireAuth', async (request: FastifyRequest) => {
    request.userId = 'owner';
  });
  await queueRoutes(app);
});
afterEach(async () => {
  await app.close();
});

it.each([true, false])(
  'persists the owner automatic-print policy as a queue field: %s',
  async (enabled) => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/queues',
      payload: { name: 'Clinic', mode: 'booking', monitor_auto_print: enabled },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(mockDb.inserted[0]).toMatchObject({ owner_id: 'owner', monitor_auto_print: enabled });
    expect(response.json().queue.monitor_auto_print).toBe(enabled);
  },
);

it('rejects a non-boolean policy before writing a queue', async () => {
  const response = await app.inject({
    method: 'POST',
    url: '/api/queues',
    payload: { name: 'Clinic', mode: 'booking', monitor_auto_print: 'true' },
  });
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({ error: 'invalid_monitor_auto_print' });
  expect(mockDb.inserted).toHaveLength(0);
});
