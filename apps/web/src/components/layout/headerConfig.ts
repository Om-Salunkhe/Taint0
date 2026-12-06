export interface HeaderNavLink {
  label: string;
  href: string;
}

export function isMarketingRoute(pathname: string): boolean {
  return pathname === "/";
}

export const MARKETING_NAV_LINKS: HeaderNavLink[] = [
  { label: "New trade", href: "/new" },
  { label: "Trades", href: "/trades" },
  { label: "Pools", href: "/pool" },
  { label: "Insurers", href: "/agents" },
  { label: "About the agents", href: "/agents/info" },
];

export const APP_NAV_LINKS: HeaderNavLink[] = [
  { label: "Trades", href: "/trades" },
  { label: "Pools", href: "/pool" },
  { label: "Insurers", href: "/agents" },
  { label: "About the agents", href: "/agents/info" },
];
