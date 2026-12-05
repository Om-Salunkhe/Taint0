import { buildApp } from './app.js';
import { env } from './env.js';

const app = await buildApp();
if (!env.staffPassword) app.log.warn('STAFF_PASSWORD is not set: the staff page is off.');
await app.listen({ port: env.port, host: env.host });
