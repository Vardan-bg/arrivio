import type { FastifyRequest } from 'fastify';
/** Queries may contain guest recovery/invitation credentials. Keep routing and
 * request IDs in logs without copying URL query values or authorization headers. */
export function requestLogger(stream?: { write(message: string): void }) {
  return {
    ...(stream ? { stream } : {}),
    serializers: {
      req(request: FastifyRequest) {
        return {
          method: request.method,
          url: typeof request.url === 'string' ? request.url.split('?')[0] : undefined,
          host: request.hostname,
          remoteAddress: request.ip,
          remotePort: request.raw?.socket?.remotePort,
        };
      },
    },
  };
}
