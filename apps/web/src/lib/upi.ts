// Same `upi://pay` format as apps/agents/src/upi.ts. Any UPI app (GPay, PhonePe,
// Paytm) opens it with payee, amount and note prefilled. The note carries the
// trade reference so the bank statement matches the escrow.

export function upiPaymentUri(p: {
  vpa: string;
  payeeName?: string;
  amountInr: number;
  note: string;
}): string {
  const fields: [string, string][] = [
    ["pa", p.vpa],
    ...(p.payeeName ? [["pn", p.payeeName] as [string, string]] : []),
    ["am", p.amountInr.toFixed(2)],
    ["cu", "INR"],
    ["tn", p.note],
  ];
  return `upi://pay?${fields
    .map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, "@")}`)
    .join("&")}`;
}
