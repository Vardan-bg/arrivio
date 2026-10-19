import { expect, it } from 'vitest';
import { buildApp } from '../src/app';
it('omits recovery tokens and authorization values from real request logs without changing the request', async () => {
  const lines: string[] = [];
  const app = await buildApp({
    logStream: {
      write: (line) => {
        lines.push(line);
      },
    },
  });
  app.get<{ Querystring: { manageToken: string } }>('/logging-probe', async (request) => ({
    token: request.query.manageToken,
  }));
  try {
    const response = await app.inject({
      method: 'GET',
      url: '/logging-probe?manageToken=private-recovery-value&locale=es',
      headers: { authorization: 'Bearer private-auth-value' },
    });
    expect(response.json()).toEqual({ token: 'private-recovery-value' });
    await app.inject({ method: 'GET', url: '/missing-route?manageToken=private-recovery-value' });
    const output = lines.join('');
    expect(output).not.toContain('private-recovery-value');
    expect(output).not.toContain('private-auth-value');
    expect(output).toContain('/logging-probe');
    expect(output).not.toContain('manageToken');
  } finally {
    await app.close();
  }
});
