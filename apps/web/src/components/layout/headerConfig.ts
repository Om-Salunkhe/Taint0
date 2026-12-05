export interface HeaderNavLink {
  label: string;
  href: string;
}

export function isMarketingRoute(pathname: string): boolean {
  return pathname === "/";
}

export const MARKETING_NAV_LINKS: HeaderNavLink[] = [
  { label: "New Trade", href: "/new" },
  { label: "My Trades", href: "/trades" },
  { label: "Pool", href: "/pool" },
  { label: "Firm Console", href: "/agents" },
  { label: "Architecture", href: "/agents/info" },
];

export const APP_NAV_LINKS: HeaderNavLink[] = [
  { label: "My Trades", href: "/trades" },
  { label: "Pool", href: "/pool" },
  { label: "Firm Console", href: "/agents" },
  { label: "Architecture", href: "/agents/info" },
];
