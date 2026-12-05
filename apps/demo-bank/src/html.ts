// Server-rendered pages. Every page says plainly that this is a test bank.

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "₹1,23,456.78" (Indian grouping). */
export const money = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "04 Dec 2026", the IST calendar day. */
export function day(iso: string) {
  const d = new Date(new Date(iso).getTime() + 330 * 60_000);
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Rupees typed in a form ("500", "1,250.50") → paise, or NaN. */
export const toPaise = (rupees: string | undefined) => {
  const n = Number((rupees ?? '').replace(/[,\s₹]/g, ''));
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};

export function page(title: string, body: string, nav = '') {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Demo Bank</title>
<style>
body{font:15px/1.5 system-ui,sans-serif;margin:0;color:#1d2433;background:#f6f7f9}
.banner{background:#fff4d6;border-bottom:1px solid #e6c766;padding:8px 24px;font-size:13px}
header{display:flex;justify-content:space-between;align-items:center;padding:16px 24px;background:#fff;border-bottom:1px solid #e3e6ea}
main{max-width:960px;margin:24px auto;padding:0 24px}
table{border-collapse:collapse;width:100%;background:#fff;margin:8px 0 24px}
th,td{border:1px solid #e3e6ea;padding:8px 10px;text-align:left;font-size:14px}
th{background:#f0f2f5}
dl{display:grid;grid-template-columns:200px 1fr;gap:4px 16px;background:#fff;padding:16px;border:1px solid #e3e6ea}
dt{color:#5b6472}
form.inline{display:inline}
fieldset{border:1px solid #e3e6ea;background:#fff;margin:0 0 16px;padding:12px 16px}
label{display:block;margin:6px 0}
input,select{font:inherit;padding:4px 6px}
.error{color:#a3261b}
</style></head><body>
<div class="banner"><strong>Demo Bank</strong> is a test bank for Taint Zero demos. It is not a real bank and holds no real money.</div>
<header><strong>Demo Bank</strong><nav>${nav}</nav></header>
<main>${body}</main></body></html>`;
}
