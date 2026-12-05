// The UPI payment link the app shows as a QR code. It carries the seller's UPI ID, so it is served by the agents API
// only and never posted to a topic.

export function upiPaymentUri(p: { vpa: string; name?: string; amountPaise: string; tradeId: string }): string {
  const amount = (Number(p.amountPaise) / 100).toFixed(2);
  const fields: [string, string][] = [['pa', p.vpa], ...(p.name ? [['pn', p.name] as [string, string]] : []), ['am', amount], ['cu', 'INR'], ['tn', p.tradeId]];
  return `upi://pay?${fields.map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')}`;
}
