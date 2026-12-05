// Demo Bank: customer sign-in and account page (with the Holds table the hold_demo proof reads), and a staff page to
// create accounts, add transactions, and put or lift holds.

import { randomBytes, timingSafeEqual } from 'node:crypto';
import Fastify, { type FastifyReply, type FastifyRequest } from 'fastify';
import { env } from './env.js';
import { day, esc, money, page, toPaise } from './html.js';
import * as store from './store.js';

type Session = { kind: 'customer'; accountId: string; expires: number } | { kind: 'staff'; expires: number };
const SESSION_MS = 60 * 60_000;
const COOKIE = 'db_sid';

export async function buildApp(opts: { logger?: boolean } = {}) {
  const app = Fastify({ logger: opts.logger ?? true });
  const sessions = new Map<string, Session>();

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, Object.fromEntries(new URLSearchParams(body as string)));
  });

  const cookieOf = (req: FastifyRequest) =>
    (req.headers.cookie ?? '')
      .split(';')
      .map((c) => c.trim().split('='))
      .find(([k]) => k === COOKIE)?.[1];

  const sessionOf = (req: FastifyRequest): Session | undefined => {
    const sid = cookieOf(req);
    const s = sid ? sessions.get(sid) : undefined;
    if (!s || s.expires < Date.now()) return undefined;
    return s;
  };

  const startSession = (reply: FastifyReply, s: Session) => {
    const sid = randomBytes(24).toString('hex');
    sessions.set(sid, s);
    reply.header(
      'set-cookie',
      `${COOKIE}=${sid}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_MS / 1000}${env.cookieSecure ? '; Secure' : ''}`,
    );
  };

  const endSession = (req: FastifyRequest, reply: FastifyReply) => {
    const sid = cookieOf(req);
    if (sid) sessions.delete(sid);
    reply.header('set-cookie', `${COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
  };

  /** Only same-site paths, so `next` can't send a visitor elsewhere. */
  const safeNext = (next: unknown) => (typeof next === 'string' && next.startsWith('/') && !next.startsWith('//') ? next : '/account');

  const html = (reply: FastifyReply, body: string, code = 200) => reply.code(code).type('text/html; charset=utf-8').send(body);

  app.get('/health', async () => ({ ok: true }));
  app.get('/', async (_req, reply) => reply.redirect('/account'));

  // ---- customers ----

  const loginForm = (next: string, error = '') =>
    page(
      'Sign in',
      `<h1>Sign in</h1>${error ? `<p class="error">${esc(error)}</p>` : ''}
<form method="post" action="/login"><input type="hidden" name="next" value="${esc(next)}">
<label>Username <input name="username" autocomplete="username" required></label>
<label>Password <input name="password" type="password" autocomplete="current-password" required></label>
<button type="submit">Sign in</button></form>`,
    );

  app.get<{ Querystring: { next?: string } }>('/login', async (req, reply) => html(reply, loginForm(safeNext(req.query.next))));

  app.post<{ Body: Record<string, string> }>('/login', async (req, reply) => {
    const next = safeNext(req.body?.next);
    const a = store.verifyLogin(req.body?.username ?? '', req.body?.password ?? '');
    if (!a) return html(reply, loginForm(next, 'Wrong username or password.'), 401);
    startSession(reply, { kind: 'customer', accountId: a.id, expires: Date.now() + SESSION_MS });
    return reply.redirect(next, 303);
  });

  app.post('/logout', async (req, reply) => {
    endSession(req, reply);
    return reply.redirect('/login', 303);
  });

  app.get('/account', async (req, reply) => {
    const s = sessionOf(req);
    if (s?.kind !== 'customer') return reply.redirect(`/login?next=${encodeURIComponent('/account')}`);
    const a = store.getAccount(s.accountId);
    if (!a) return reply.redirect('/login');
    const holds = store.holdsOf(a.id);
    const txns = store.transactionsOf(a.id);
    const onHold = store.activeHoldPaise(a.id);
    return html(
      reply,
      page(
        'Account',
        `<h1>Savings account</h1>
<dl><dt>Account holder</dt><dd>${esc(a.holderName)}</dd>
<dt>Account number</dt><dd>${a.accountNumber}</dd>
<dt>Balance</dt><dd>${money(a.balancePaise)}</dd>
<dt>Amount on hold</dt><dd>${money(onHold)}</dd></dl>
<h2>Holds</h2>
<table><thead><tr><th>Reference</th><th>UPI reference (UTR)</th><th>Amount</th><th>Date placed</th><th>Status</th></tr></thead><tbody>
${
  holds.length
    ? holds
        .map(
          (h) =>
            `<tr><td>${h.reference}</td><td>${h.utr}</td><td>${money(h.amountPaise)}</td><td>${day(h.placedAt)}</td><td>${h.status === 'active' ? 'Active' : 'Lifted'}</td></tr>`,
        )
        .join('\n')
    : '<tr><td colspan="5">No holds</td></tr>'
}
</tbody></table>
<h2>Transactions</h2>
<table><thead><tr><th>Date</th><th>Description</th><th>Amount</th><th>Dr/Cr</th><th>Balance</th></tr></thead><tbody>
${
  txns.length
    ? txns
        .map(
          (t) =>
            `<tr><td>${day(t.at)}</td><td>${esc(t.description)}</td><td>${money(t.amountPaise)}</td><td>${t.direction === 'credit' ? 'Cr' : 'Dr'}</td><td>${money(t.balanceAfterPaise)}</td></tr>`,
        )
        .join('\n')
    : '<tr><td colspan="5">No transactions</td></tr>'
}
</tbody></table>`,
        '<form class="inline" method="post" action="/logout"><button>Sign out</button></form>',
      ),
    );
  });

  // ---- staff ----

  const staffOff = () =>
    page('Staff', '<h1>Staff page is off</h1><p>Set <code>STAFF_PASSWORD</code> to turn it on.</p>');

  const isStaff = (req: FastifyRequest) => sessionOf(req)?.kind === 'staff';

  app.get('/staff/login', async (_req, reply) => {
    if (!env.staffPassword) return html(reply, staffOff(), 503);
    return html(
      reply,
      page(
        'Staff sign-in',
        `<h1>Staff sign-in</h1><form method="post" action="/staff/login"><label>Staff password <input name="password" type="password" required></label><button>Sign in</button></form>`,
      ),
    );
  });

  app.post<{ Body: Record<string, string> }>('/staff/login', async (req, reply) => {
    if (!env.staffPassword) return html(reply, staffOff(), 503);
    const given = Buffer.from(req.body?.password ?? '');
    const want = Buffer.from(env.staffPassword);
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
      return html(reply, page('Staff sign-in', '<h1>Staff sign-in</h1><p class="error">Wrong password.</p><p><a href="/staff/login">Try again</a></p>'), 401);
    }
    startSession(reply, { kind: 'staff', expires: Date.now() + SESSION_MS });
    return reply.redirect('/staff', 303);
  });

  const staffPage = (message = '', error = '') => {
    const rows = store
      .accounts()
      .map((a) => {
        const holds = store.holdsOf(a.id);
        return `<fieldset><legend><strong>${esc(a.holderName)}</strong> · ${a.accountNumber} · user <code>${esc(a.username)}</code> · balance ${money(a.balancePaise)}</legend>
<form method="post" action="/staff/transactions"><input type="hidden" name="accountId" value="${a.id}">
Add transaction: <select name="direction"><option value="credit">Credit</option><option value="debit">Debit</option></select>
<input name="amount" placeholder="Amount ₹" required size="10"> <input name="description" placeholder="Description, e.g. UPI/CR/412345678901/NAME" required size="40">
<button>Add</button></form>
<form method="post" action="/staff/holds"><input type="hidden" name="accountId" value="${a.id}">
Put hold: <input name="utr" placeholder="UTR (12 digits)" required size="14"> <input name="amount" placeholder="Amount ₹" required size="10"> <button>Put hold</button></form>
${
  holds.length
    ? `<table><thead><tr><th>Reference</th><th>UTR</th><th>Amount</th><th>Placed</th><th>Status</th><th></th></tr></thead><tbody>${holds
        .map(
          (h) =>
            `<tr><td>${h.reference}</td><td>${h.utr}</td><td>${money(h.amountPaise)}</td><td>${day(h.placedAt)}</td><td>${h.status}</td><td>${
              h.status === 'active'
                ? `<form class="inline" method="post" action="/staff/holds/${h.reference}/lift"><button>Lift hold</button></form>`
                : ''
            }</td></tr>`,
        )
        .join('')}</tbody></table>`
    : ''
}</fieldset>`;
      })
      .join('\n');
    return page(
      'Staff',
      `<h1>Staff</h1>${message ? `<p>${esc(message)}</p>` : ''}${error ? `<p class="error">${esc(error)}</p>` : ''}
<fieldset><legend><strong>Create account</strong></legend><form method="post" action="/staff/accounts">
<label>Holder name <input name="holderName" required></label>
<label>Username <input name="username" required></label>
<label>Password <input name="password" type="password" required minlength="8"></label>
<label>Opening balance ₹ <input name="opening" value="0"></label>
<button>Create</button></form></fieldset>
${rows || '<p>No accounts yet.</p>'}`,
      '<form class="inline" method="post" action="/logout"><button>Sign out</button></form>',
    );
  };

  const staffGuard = (req: FastifyRequest, reply: FastifyReply) => {
    if (!env.staffPassword) return html(reply, staffOff(), 503);
    if (!isStaff(req)) return reply.redirect('/staff/login');
    return undefined;
  };

  app.get('/staff', async (req, reply) => staffGuard(req, reply) ?? html(reply, staffPage()));

  app.post<{ Body: Record<string, string> }>('/staff/accounts', async (req, reply) => {
    const blocked = staffGuard(req, reply);
    if (blocked) return blocked;
    const r = store.createAccount({
      holderName: req.body?.holderName ?? '',
      username: req.body?.username ?? '',
      password: req.body?.password ?? '',
      openingPaise: toPaise(req.body?.opening || '0'),
    });
    return r.ok
      ? html(reply, staffPage(`Created account ${r.value.accountNumber} for ${r.value.holderName}.`))
      : html(reply, staffPage('', r.error), 400);
  });

  app.post<{ Body: Record<string, string> }>('/staff/transactions', async (req, reply) => {
    const blocked = staffGuard(req, reply);
    if (blocked) return blocked;
    const direction = req.body?.direction === 'debit' ? 'debit' : 'credit';
    const r = store.addTransaction(req.body?.accountId ?? '', direction, toPaise(req.body?.amount), req.body?.description ?? '');
    return r.ok ? html(reply, staffPage('Transaction added.')) : html(reply, staffPage('', r.error), 400);
  });

  app.post<{ Body: Record<string, string> }>('/staff/holds', async (req, reply) => {
    const blocked = staffGuard(req, reply);
    if (blocked) return blocked;
    const r = store.placeHold(req.body?.accountId ?? '', req.body?.utr ?? '', toPaise(req.body?.amount));
    return r.ok ? html(reply, staffPage(`Hold ${r.value.reference} placed.`)) : html(reply, staffPage('', r.error), 400);
  });

  app.post<{ Params: { reference: string } }>('/staff/holds/:reference/lift', async (req, reply) => {
    const blocked = staffGuard(req, reply);
    if (blocked) return blocked;
    const r = store.liftHold(req.params.reference);
    return r.ok ? html(reply, staffPage(`Hold ${r.value.reference} lifted.`)) : html(reply, staffPage('', r.error), 400);
  });

  return app;
}
