// The text the seller's wallet signs to read the dispute letter. It must match apps/agents/src/letter.ts exactly: the
// agents API checks the signature against this message and the seller's wallet.
export const letterMessage = (tradeId: string, signedAt: string) => `Taint Zero: show the dispute letter for trade ${tradeId}. Signed at ${signedAt}.`;
