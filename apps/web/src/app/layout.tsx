import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "@/styles/globals.css";
import { RootProviders } from "@/components/providers/RootProviders";
import { AppNavbar } from "@/components/layout/AppNavbar";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
});

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("taintzero-theme");var m=t==="light"?"light":"dark";document.documentElement.dataset.theme=m;document.documentElement.classList.toggle("dark",m==="dark");}catch(e){}})();`;

export const metadata: Metadata = {
  title: {
    default: "Taint Zero | P2P Freeze Cover",
    template: "%s | Taint Zero",
  },
  description: "AI-underwritten freeze protection for P2P traders",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${jetbrainsMono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="bg-canvas text-foreground selection:bg-brand/30 flex min-h-screen flex-col font-sans antialiased">
        <RootProviders>
          <AppNavbar />
          {children}
        </RootProviders>
      </body>
    </html>
  );
}
