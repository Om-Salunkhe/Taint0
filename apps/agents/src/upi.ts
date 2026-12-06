// The UPI payment link the app shows as a QR code. It carries the seller's UPI ID, so it is served by the agents API
// only and never posted to a topic.

import { z } from 'zod';

/** Where the buyer pays for one trade: the seller's UPI ID, and the name a UPI app shows for it. */
export interface Payee {
  vpa: string;
  name?: string;
}

export const upiId = z.string().trim().max(100).regex(/^[\w.-]+@[\w.-]+$/, 'expected a UPI ID like name@bank');
export const upiName = z.string().trim().min(1).max(60);

/** The optional payee fields of a request body, as one Payee (or none when no UPI ID was given). */
export const payeeOf = (b: { sellerUpiId?: string; sellerUpiName?: string }): Payee | undefined =>
  b.sellerUpiId ? { vpa: b.sellerUpiId, ...(b.sellerUpiName ? { name: b.sellerUpiName } : {}) } : undefined;

export function upiPaymentUri(p: { vpa: string; name?: string; amountPaise: string; tradeId: string }): string {
  const amount = (Number(p.amountPaise) / 100).toFixed(2);
  const fields: [string, string][] = [['pa', p.vpa], ...(p.name ? [['pn', p.name] as [string, string]] : []), ['am', amount], ['cu', 'INR'], ['tn', p.tradeId]];
  return `upi://pay?${fields.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')}`;
}
