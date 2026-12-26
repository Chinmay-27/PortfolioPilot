import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Logo, Nav } from "@/components/nav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PortfolioPilot",
  description: "Track your NSE/BSE holdings, P&L, dividends and XIRR",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col md:flex-row">
        <header className="sticky top-0 z-20 flex shrink-0 items-center gap-4 border-b border-zinc-800/80 bg-background/90 px-4 py-3 backdrop-blur md:h-screen md:w-24 md:flex-col md:gap-10 md:border-r md:border-b-0 md:px-0 md:py-8">
          <Logo />
          <Nav />
        </header>
        <main className="min-w-0 flex-1 px-4 py-6 sm:px-8 md:py-10">
          <div className="mx-auto w-full max-w-7xl">{children}</div>
        </main>
      </body>
    </html>
  );
}
