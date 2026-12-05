"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";

/** Renders `value` as an SVG QR code. Dark modules on white so every scanner reads it. */
export function QrCode({
  value,
  size = 200,
  label,
}: {
  value: string;
  size?: number;
  label: string;
}) {
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toString(value, { type: "svg", margin: 1, errorCorrectionLevel: "M" })
      .then((markup) => !cancelled && setSvg(markup))
      .catch(() => !cancelled && setSvg(null));
    return () => {
      cancelled = true;
    };
  }, [value]);

  return (
    <div
      role="img"
      aria-label={label}
      style={{ width: size, height: size }}
      className="overflow-hidden rounded-xl bg-white p-2 [&>svg]:h-full [&>svg]:w-full"
      // Markup comes from the qrcode library, built from our own string.
      dangerouslySetInnerHTML={svg ? { __html: svg } : undefined}
    />
  );
}
