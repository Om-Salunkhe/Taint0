// The dispute letter is the seller's: it names the seller's own UPI reference and goes to the seller's bank. The API
// shows it only to the seller's wallet, proven by a fresh signature, so the web app's server (which holds the API
// token) can't hand it to anyone else. The message is plain text the wallet shows before signing.

import { verifyMessage } from 'ethers';

/** How long a signature for the letter stays good. */
export const LETTER_SIGNATURE_SECONDS = 600;

export const letterMessage = (tradeId: string, signedAt: string) => `Taint Zero: show the dispute letter for trade ${tradeId}. Signed at ${signedAt}.`;

/** Checks the signature is the seller's, for this trade, and recent. Returns why not, or undefined when it is. */
export function letterAccessError(a: { tradeId: string; sellerWallet: string; signedAt: string; signature: string }, nowMs = Date.now()): string | undefined {
  const at = Date.parse(a.signedAt);
  if (!Number.isFinite(at)) return 'signedAt is not a date';
  if (at > nowMs + 60_000 || nowMs - at > LETTER_SIGNATURE_SECONDS * 1000) return 'the signature has expired; sign again';
  let signer: string;
  try {
    signer = verifyMessage(letterMessage(a.tradeId, a.signedAt), a.signature);
  } catch {
    return 'not a valid signature';
  }
  return signer.toLowerCase() === a.sellerWallet.toLowerCase() ? undefined : "only the seller's wallet can see this letter";
}
