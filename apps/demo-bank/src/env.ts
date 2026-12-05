// Settings from the environment (.env in development).
import { fileURLToPath } from 'node:url';

const num = (v: string | undefined, fallback: number) => (v && Number.isFinite(Number(v)) ? Number(v) : fallback);

export const env = {
  port: num(process.env.PORT, 4100),
  host: process.env.HOST || '0.0.0.0',
  /** Password for the staff page (create accounts, put and lift holds). Unset: the staff page is off. */
  staffPassword: process.env.STAFF_PASSWORD || undefined,
  /** Set when served over HTTPS (a tunnel or host), so session cookies are marked Secure. */
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  dataFile: process.env.DEMO_BANK_DATA_FILE || fileURLToPath(new URL('../.data/demo-bank.json', import.meta.url)),
};
