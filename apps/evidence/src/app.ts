import Fastify from 'fastify';
import { api } from './api.js';
import { callback } from './callback.js';
import { env } from './env.js';

/** Builds the server without listening, so tests can call it with `app.inject`. */
export async function buildApp(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });

  // CORS for browser UIs on other origins. CORS_ORIGINS is a comma-separated list, or * for any.
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (origin && (env.corsOrigins.includes('*') || env.corsOrigins.includes(origin))) {
      reply.header('Access-Control-Allow-Origin', env.corsOrigins.includes('*') ? '*' : origin);
      reply.header('Vary', 'Origin');
      reply.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      reply.header('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') return reply.code(204).send();
  });

  // One error shape for every failure: { error: { code, message? } }.
  app.setErrorHandler((err: Error & { statusCode?: number; validation?: unknown }, req, reply) => {
    if (err.validation) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: err.message } });
    req.log.error({ err }, 'Unhandled error');
    return reply.code(err.statusCode && err.statusCode < 500 ? err.statusCode : 500).send({ error: { code: 'INTERNAL' } });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ error: { code: 'NOT_FOUND' } }));

  app.get('/health', async () => ({ ok: true }));
  await app.register(api, { prefix: '/v1' });
  await app.register(callback);
  return app;
}
