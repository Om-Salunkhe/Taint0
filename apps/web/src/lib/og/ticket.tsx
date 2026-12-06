// Share (Open Graph) images, drawn as SVG by next/og (satori) and rasterised to PNG. No image files: the logo, icons
// and the ticket are all shapes here. The look follows the order ticket on /new (trade/create/OrderTicket.tsx).
//
// Satori can't read the CSS theme, so the dark-theme tokens from packages/ui/src/tailwind/theme.css are repeated
// here. The bundled font (Noto Sans, Latin) has no ₹ glyph, so rupee amounts are written "INR".

import { ImageResponse } from "next/og";
import type { ReactNode } from "react";

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/png";

const C = {
  canvas: "#0a0f14",
  surface: "#0f161d",
  elevated: "#17212b",
  foreground: "#e8eef3",
  secondary: "#b6c2cc",
  muted: "#7d8b97",
  subtle: "#56636e",
  line: "rgba(232, 238, 243, 0.10)",
  lineSoft: "rgba(232, 238, 243, 0.06)",
  brand: "#34c7b0",
  brandMuted: "#7fe0d0",
  brandDeep: "#1f9a88",
  brandDarker: "#167a6c",
  onBrand: "#06151a",
  success: "#93dea9",
  warning: "#efc271",
  danger: "#f58f96",
} as const;

export type Tone = "neutral" | "brand" | "success" | "warning" | "danger";

const TONE: Record<Tone, string> = {
  neutral: C.secondary,
  brand: C.brandMuted,
  success: C.success,
  warning: C.warning,
  danger: C.danger,
};

// ---------------------------------------------------------------- formatting

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const usd = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtInr = (n: number) => `INR ${inr.format(Math.round(n))}`;
export const fmtUsdc = (n: number) => usd.format(n);
export const fmtPct = (n: number) => `${Math.round(n * 10) / 10}%`;

// ---------------------------------------------------------------- shapes

/** The Taint Zero mark: the stepped squares of the logo, drawn as rects. */
function Mark({ size = 44, color = C.brand }: { size?: number; color?: string }) {
  const squares: [number, number, number][] = [
    [368, 116, 114], [596, 112, 116], [276, 238, 86], [484, 232, 112], [192, 358, 58], [386, 342, 86],
    [600, 344, 108], [110, 460, 44], [298, 460, 58], [500, 456, 84], [194, 560, 44], [88, 658, 28],
  ];
  return (
    <svg width={size} height={size} viewBox="80 100 640 600">
      {squares.map(([x, y, s]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width={s} height={s} fill={color} />
      ))}
    </svg>
  );
}

export type IconName = "arrow-up" | "arrow-down" | "shield" | "clock" | "lock" | "users" | "coins" | "chart" | "check" | "bolt";

/** A few lucide-style line icons as SVG paths. */
function Icon({ name, size = 18, color = C.brandMuted }: { name: IconName; size?: number; color?: string }) {
  const p = { fill: "none", stroke: color, strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const paths: Record<IconName, ReactNode> = {
    "arrow-up": <path d="M7 17 17 7M7 7h10v10" {...p} />,
    "arrow-down": <path d="M17 7 7 17M17 17H7V7" {...p} />,
    shield: <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" {...p} />,
    clock: (
      <g>
        <circle cx="12" cy="12" r="10" {...p} />
        <path d="M12 6v6l4 2" {...p} />
      </g>
    ),
    lock: (
      <g>
        <rect x="3" y="11" width="18" height="11" rx="2" {...p} />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" {...p} />
      </g>
    ),
    users: (
      <g>
        <circle cx="9" cy="7" r="4" {...p} />
        <path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 3.1a4 4 0 0 1 0 7.8M22 21v-2a4 4 0 0 0-3-3.9" {...p} />
      </g>
    ),
    coins: (
      <g>
        <circle cx="8" cy="8" r="6" {...p} />
        <path d="M18.1 10.4A6 6 0 1 1 10.3 18M7 6h1v4M16.7 13.9l.7.7-2.8 2.8" {...p} />
      </g>
    ),
    chart: <path d="M3 3v18h18M7 16l4-6 4 3 5-7" {...p} />,
    check: (
      <g>
        <circle cx="12" cy="12" r="10" {...p} />
        <path d="m9 12 2 2 4-4" {...p} />
      </g>
    ),
    bolt: <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" {...p} />,
  };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      {paths[name]}
    </svg>
  );
}

function Corner({ pos }: { pos: "tl" | "tr" | "bl" | "br" }) {
  const side = 18;
  const b = `3px solid ${C.brand}`;
  const style = {
    tl: { top: -1, left: -1, borderTop: b, borderLeft: b, borderTopLeftRadius: 10 },
    tr: { top: -1, right: -1, borderTop: b, borderRight: b, borderTopRightRadius: 10 },
    bl: { bottom: -1, left: -1, borderBottom: b, borderLeft: b, borderBottomLeftRadius: 10 },
    br: { bottom: -1, right: -1, borderBottom: b, borderRight: b, borderBottomRightRadius: 10 },
  }[pos];
  return <div style={{ position: "absolute", width: side, height: side, display: "flex", ...style }} />;
}

// ---------------------------------------------------------------- the ticket

export interface OgRow {
  icon: IconName;
  label: string;
  value: string;
  tone?: Tone;
}

export interface OgTicket {
  /** Header pill, e.g. "Sell order". */
  kind: string;
  kindIcon?: IconName;
  /** Header pill on the right, e.g. "Cover · 100%". */
  badge?: string;
  /** Eyebrow over the amount. */
  eyebrow: string;
  amount: string;
  /** Unit chip beside the eyebrow, e.g. "USDC". */
  unit?: string;
  /** The line under the amount: left and right. */
  sub?: [string, string?];
  rows: OgRow[];
  /** Rows under the "Protected by" perforation. */
  protectedRows?: OgRow[];
}

function Row({ row }: { row: OgRow }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 20, padding: "7px 0" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexShrink: 0 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 36,
            height: 36,
            borderRadius: 10,
            border: `1px solid ${C.line}`,
            background: "rgba(232, 238, 243, 0.04)",
          }}
        >
          <Icon name={row.icon} size={18} />
        </div>
        <span style={{ fontSize: 19, color: C.muted }}>{row.label}</span>
      </div>
      <span
        style={{
          fontSize: 19,
          maxWidth: 270,
          overflow: "hidden",
          whiteSpace: "nowrap",
          textOverflow: "ellipsis",
          color: row.tone ? TONE[row.tone] : C.foreground,
        }}
      >
        {row.value}
      </span>
    </div>
  );
}

function Ticket({ t }: { t: OgTicket }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 470,
        borderRadius: 32,
        border: `1px solid ${C.line}`,
        background: C.canvas,
        overflow: "hidden",
        boxShadow: "0 30px 80px rgba(0, 0, 0, 0.45)",
      }}
    >
      {/* Brand header with the grid */}
      <div
        style={{
          display: "flex",
          position: "relative",
          height: 124,
          padding: "22px 26px",
          backgroundImage: `linear-gradient(135deg, ${C.brand} 0%, ${C.brandDeep} 55%, ${C.brandDarker} 100%)`,
          color: C.onBrand,
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            opacity: 0.13,
            backgroundImage:
              "linear-gradient(to right, #06151a 1px, transparent 1px), linear-gradient(to bottom, #06151a 1px, transparent 1px)",
            backgroundSize: "28px 28px",
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            backgroundImage: `radial-gradient(120% 90% at 100% 0%, rgba(255,255,255,0.22) 0%, transparent 55%)`,
          }}
        />
        <div style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "5px 14px 5px 6px",
                borderRadius: 999,
                background: "rgba(6, 21, 26, 0.15)",
                fontSize: 16,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 22,
                  height: 22,
                  borderRadius: 999,
                  background: "rgba(6, 21, 26, 0.2)",
                }}
              >
                <Icon name={t.kindIcon ?? "arrow-up"} size={14} color={C.onBrand} />
              </div>
              <span>{t.kind}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, opacity: 0.85 }}>
              <Mark size={16} color={C.onBrand} />
              <span>Hedera testnet</span>
            </div>
          </div>
          {t.badge && (
            <div style={{ display: "flex", padding: "5px 14px", borderRadius: 999, background: "rgba(6, 21, 26, 0.15)", fontSize: 16 }}>
              {t.badge}
            </div>
          )}
        </div>
      </div>

      {/* Amount card */}
      <div style={{ display: "flex", padding: "0 22px", marginTop: -38 }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            position: "relative",
            width: "100%",
            padding: "20px 22px",
            borderRadius: 20,
            border: `1px solid ${C.line}`,
            background: C.surface,
          }}
        >
          <Corner pos="tl" />
          <Corner pos="tr" />
          <Corner pos="bl" />
          <Corner pos="br" />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: 13, letterSpacing: 2.2, textTransform: "uppercase", color: C.brandMuted }}>{t.eyebrow}</span>
            {t.unit && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "3px 10px",
                  borderRadius: 999,
                  background: "rgba(111, 208, 140, 0.12)",
                  color: C.success,
                  fontSize: 14,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: 16,
                    height: 16,
                    borderRadius: 999,
                    background: C.success,
                    color: "rgba(0,0,0,0.7)",
                    fontSize: 10,
                  }}
                >
                  $
                </div>
                {t.unit}
              </div>
            )}
          </div>
          <span
            style={{
              marginTop: 10,
              fontSize: t.amount.length > 14 ? 38 : t.amount.length > 10 ? 44 : 52,
              letterSpacing: -1.5,
              whiteSpace: "nowrap",
              color: C.foreground,
              lineHeight: 1.05,
            }}
          >
            {t.amount}
          </span>
          {t.sub && (
            <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, fontSize: 16, color: C.muted }}>
              <span>{t.sub[0]}</span>
              {t.sub[1] && <span style={{ color: C.secondary }}>{t.sub[1]}</span>}
            </div>
          )}
        </div>
      </div>

      {/* Rows */}
      <div style={{ display: "flex", flexDirection: "column", padding: "12px 28px 0" }}>
        {t.rows.slice(0, 3).map((r) => (
          <Row key={r.label} row={r} />
        ))}
      </div>

      {t.protectedRows && t.protectedRows.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
          {/* Perforation */}
          <div style={{ display: "flex", position: "relative", width: "100%", height: 28, alignItems: "center", marginTop: 8 }}>
            <div
              style={{
                position: "absolute",
                left: -14,
                top: 0,
                width: 28,
                height: 28,
                borderRadius: 999,
                border: `1px solid ${C.line}`,
                background: C.canvas,
              }}
            />
            <div
              style={{
                position: "absolute",
                right: -14,
                top: 0,
                width: 28,
                height: 28,
                borderRadius: 999,
                border: `1px solid ${C.line}`,
                background: C.canvas,
              }}
            />
            <div style={{ display: "flex", flex: 1, margin: "0 28px", borderTop: `2px dashed ${C.line}` }} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", padding: "4px 28px 0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, letterSpacing: 2.2, color: C.brandMuted }}>
              <Icon name="lock" size={15} />
              <span>PROTECTED BY</span>
            </div>
            {t.protectedRows.slice(0, 2).map((r) => (
              <Row key={r.label} row={r} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the page

export interface OgCard {
  /** Uppercase line over the title. */
  eyebrow: string;
  title: string;
  subtitle?: string;
  /** Small chips along the bottom left. */
  chips?: { label: string; tone?: Tone }[];
  ticket: OgTicket;
}

function Page({ card }: { card: OgCard }) {
  const titleSize = card.title.length > 28 ? 58 : card.title.length > 20 ? 62 : 76;
  return (
    <div
      style={{
        display: "flex",
        position: "relative",
        width: "100%",
        height: "100%",
        background: C.canvas,
        color: C.foreground,
        fontFamily: "Noto Sans",
      }}
    >
      {/* Background: fine grid and a brand glow behind the ticket */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          backgroundImage:
            "linear-gradient(to right, rgba(150,190,220,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(150,190,220,0.05) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          backgroundImage:
            "radial-gradient(55% 75% at 80% 45%, rgba(52,199,176,0.20) 0%, transparent 70%), radial-gradient(40% 60% at 0% 100%, rgba(111,143,224,0.12) 0%, transparent 70%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          backgroundImage: "linear-gradient(to right, rgba(10,15,20,0.85) 0%, rgba(10,15,20,0.3) 55%, transparent 100%)",
        }}
      />

      {/* Left: brand, title, chips */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: 640,
          padding: "60px 0 56px 68px",
          position: "relative",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <Mark size={40} />
          <span style={{ fontSize: 28, letterSpacing: -0.5 }}>Taint Zero</span>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <span style={{ fontSize: 17, letterSpacing: 3, color: C.brandMuted, textTransform: "uppercase" }}>{card.eyebrow}</span>
          <span style={{ fontSize: titleSize, lineHeight: 1.02, letterSpacing: -2.5, color: C.foreground }}>{card.title}</span>
          {card.subtitle && (
            <span style={{ fontSize: 25, lineHeight: 1.35, color: C.muted, maxWidth: 540 }}>{card.subtitle}</span>
          )}
        </div>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {(card.chips ?? []).map((chip) => (
            <div
              key={chip.label}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "7px 14px",
                borderRadius: 999,
                border: `1px solid ${C.line}`,
                background: "rgba(232, 238, 243, 0.03)",
                fontSize: 16,
                color: chip.tone ? TONE[chip.tone] : C.secondary,
              }}
            >
              {chip.tone && <div style={{ display: "flex", width: 7, height: 7, borderRadius: 999, background: TONE[chip.tone] }} />}
              {chip.label}
            </div>
          ))}
        </div>
      </div>

      {/* Right: the ticket */}
      <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "center", position: "relative" }}>
        <Ticket t={card.ticket} />
      </div>
    </div>
  );
}

/**
 * Live data for a card, or null if it fails or takes longer than link previews wait (a few seconds); the card then
 * shows its static version.
 */
export async function liveOrNull<T>(load: () => Promise<T>, ms = 4000): Promise<T | null> {
  try {
    return await Promise.race([load(), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
  } catch {
    return null;
  }
}

/** Renders a share card as a 1200×630 PNG. */
export function renderOg(card: OgCard) {
  return new ImageResponse(<Page card={card} />, OG_SIZE);
}
