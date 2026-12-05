"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

/** The brand mark that sits in the middle of payment QRs: white squares on a black tile. */
export const QR_LOGO_SRC = "/assets/logo%203.png";

/**
 * Renders `value` as an SVG QR code: dark modules on white so every scanner reads it.
 * With `logoSrc`, the logo covers the centre and error correction goes up to H (30%)
 * so the code still scans. The logo covers about 5% of the area.
 */
export function QrCode({
  value,
  label,
  size,
  logoSrc,
  className = "",
}: {
  value: string;
  label: string;
  /** Fixed size in px. Omit to fill the parent's width. */
  size?: number;
  logoSrc?: string;
  className?: string;
}) {
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toString(value, {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: logoSrc ? "H" : "M",
    })
      .then((markup) => !cancelled && setSvg(markup))
      .catch(() => !cancelled && setSvg(null));
    return () => {
      cancelled = true;
    };
  }, [value, logoSrc]);

  return (
    <div
      role="img"
      aria-label={label}
      style={size ? { width: size, height: size } : undefined}
      className={`relative aspect-square overflow-hidden rounded-xl bg-white p-2 ${
        size ? "" : "w-full"
      } ${className}`}
    >
      <div
        className="h-full w-full [&>svg]:h-full [&>svg]:w-full"
        // Markup comes from the qrcode library, built from our own string.
        dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
      />
      {svg && logoSrc && (
        <span className="absolute top-1/2 left-1/2 w-[22%] -translate-x-1/2 -translate-y-1/2 rounded-[18%] bg-white p-[2.5%]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={logoSrc}
            alt=""
            className="block aspect-square w-full rounded-[14%]"
          />
        </span>
      )}
    </div>
  );
}
