# Demo Bank

A small test bank for Taint Zero demos. Every page says it is not a real bank. It exists because a real bank hold
can't be produced on demand: the `hold_demo` check in `apps/evidence` reads the **Holds** table on its account page
through Reclaim, and the evidence service signs a `HoldAttestation` for the claim.

- **Customers** sign in at `/login` and see `/account`: holder, account number, balance, the Holds table
  (Reference · UPI reference (UTR) · Amount · Date placed · Status) and transactions.
- **Staff** sign in at `/staff/login` with `STAFF_PASSWORD`. They create accounts, add transactions, put a hold naming a
  UTR, and lift it. Nothing is seeded in code.

```bash
cp .env.example .env    # set STAFF_PASSWORD
bun run dev             # http://localhost:4100
bun run test            # offline
```

Reclaim's verification browser must reach it, so serve it on a public HTTPS URL (a tunnel or a small host). Set
`COOKIE_SECURE=true` there, and set `DEMO_BANK_URL` in `apps/evidence/.env` to that URL. The data file (`.data/`) holds
hashed passwords only.
