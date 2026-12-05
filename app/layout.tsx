import type { Metadata } from "next";
import { Public_Sans } from "next/font/google";
import "./globals.css";

// One typeface for the whole portal: Public Sans, an open font made for government
// websites. Plain and readable, with figures that line up in tables.
const publicSans = Public_Sans({
  variable: "--font-public-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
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
        className={`${publicSans.variable} antialiased`}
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
