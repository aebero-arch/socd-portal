import type { Metadata } from "next";
import { Space_Grotesk, Public_Sans, IBM_Plex_Mono } from "next/font/google";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const publicSans = Public_Sans({
  variable: "--font-public-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

// Vercel sets VERCEL_ENV to "preview" for every branch except main, so the dev
// site (socd-dev.rsso11.xyz) is marked while the live site and local dev are not.
const isDevSite = process.env.VERCEL_ENV === "preview";

export const metadata: Metadata = {
  title: isDevSite ? "[DEV] SOCD Portal" : "SOCD Portal",
  description: "Statistical Operations and Coordination Division — internal portal",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${spaceGrotesk.variable} ${publicSans.variable} ${plexMono.variable} antialiased`}
      >
        {isDevSite && (
          <>
            <div aria-hidden="true" className="pointer-events-none fixed inset-x-0 top-0 z-50 h-1 bg-warm" />
            <div
              role="status"
              className="pointer-events-none fixed bottom-3 left-1/2 z-50 -translate-x-1/2 rounded-full bg-warm px-3 py-1 font-mono text-xs font-medium text-ink-900 shadow-md"
            >
              DEV · test data, not live
            </div>
          </>
        )}
        {children}
      </body>
    </html>
  );
}
