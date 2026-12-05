export function usdc(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
}
