import type { Metadata } from "next";

/**
 * Title and description for a page, repeated into its Open Graph and Twitter tags. A page's `openGraph` replaces the
 * layout's whole object, so the shared fields are set here too. The image comes from the route's opengraph-image.tsx.
 */
export function pageMeta(title: string, description: string, opts: { absoluteTitle?: boolean } = {}): Metadata {
  const full = opts.absoluteTitle ? title : `${title} | Taint Zero`;
  return {
    title: opts.absoluteTitle ? { absolute: title } : title,
    description,
    openGraph: { type: "website", siteName: "Taint Zero", locale: "en_IN", title: full, description },
    twitter: { card: "summary_large_image", title: full, description },
  };
}
