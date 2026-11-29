import type { ReactNode } from "react";
import type { Metadata } from "next";
import { Manrope, Space_Grotesk } from "next/font/google";
import { DesktopFrame } from "@/components/DesktopFrame";
import { I18nProvider } from "@/lib/i18n/react";
import "./globals.css";
import "./ui-system.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "SETBUILDER — DJ Set Prep",
  description:
    "DJ set prep for rekordbox: load a stick or collection, shape the arc by slot and duration, check energy, key and BPM, export as rekordbox XML, PDF or M3U. / Set-Vorbereitung für rekordbox.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="de"
      className={`${manrope.variable} ${spaceGrotesk.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <DesktopFrame />
        <I18nProvider>{children}</I18nProvider>
      </body>
    </html>
  );
}
