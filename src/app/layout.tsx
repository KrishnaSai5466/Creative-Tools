import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { StudioProvider } from "@/context/StudioContext";
import { TopDock } from "@/components/layout/TopDock";
import { GlobalChrome } from "@/components/layout/GlobalChrome";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta" });

export const metadata: Metadata = {
  title: "Creative Tools — Zero-Cloud Neo-Glass Studio",
  description:
    "100% browser-RAM file conversion, PDF tools, PSD layer extraction, and media utilities with zero uploads.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${jakarta.variable}`} suppressHydrationWarning>
      <body
        className="min-h-screen font-sans antialiased selection:bg-indigo-500/20"
        suppressHydrationWarning
      >
        <StudioProvider>
          <GlobalChrome />
          <TopDock />
          <main className="relative z-10 mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-6">{children}</main>
        </StudioProvider>
      </body>
    </html>
  );
}
