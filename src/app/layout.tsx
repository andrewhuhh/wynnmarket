import type { Metadata } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import { AsyncCurrencyProvider } from "@/components/layout/async-currency-provider";
import { CurrencyProvider } from "@/lib/currency";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { CurrencyToggleIcon } from "@/components/layout/currency-toggle";
import { PAGE_SHELL_CLASS_NAME } from "@/components/layout/page-shell";
// import { Chat } from "@/components/layout/chat";
import { AnnouncementBanner } from "@/components/layout/announcement-banner";
import { SurveyHost } from "@/components/layout/survey-host";
import { AppRail } from "@/components/layout/app-rail";
import { AppMenu } from "@/components/layout/app-menu";
import { ToolsProvider } from "@/components/layout/tools-context";
import { FALLBACK_EMERALDS_PER_SILVERBULL_SHARE } from "@/lib/silverbull";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const minecraftia = localFont({
  src: "../../public/fonts/Minecraftia.ttf",
  variable: "--font-minecraftia",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: "Wynncraft Market",
  description:
    "Browse real-time Wynncraft trade market listings with price history tracking. USD values are calculated based on the price of silverbull share in the market.",
  openGraph: {
    title: "Wynncraft Market",
    description:
      "Browse real-time Wynncraft trade market listings with price history tracking. USD values are calculated based on the price of silverbull share in the market.",
    type: "website",
    images: [{ url: "/opengraph-image" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Wynncraft Market",
    description:
      "Browse real-time Wynncraft trade market listings with price history tracking. USD values are calculated based on the price of silverbull share in the market.",
    images: ["/twitter-image"],
  },
  icons: {
    icon: "/emerald/liquid.png",
  },
};

function LayoutShell({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider>
      <ToolsProvider>
        <AnnouncementBanner />
        <AppRail />
        <div
          className={`${PAGE_SHELL_CLASS_NAME} pt-[var(--announcement-height)] transition-[padding-top] duration-200`}
        >
          {children}
        </div>
        <footer
          className={`${PAGE_SHELL_CLASS_NAME} border-t border-border py-6 text-xs text-muted-foreground`}
        >
          <div className="ml-auto max-w-4xl space-y-2 text-right text-pretty">
            <p>
              *USD values are calculated based on the price of silverbull share in the market.
            </p>
            <p>
              **Data provided by the{" "}
              <a
                href="https://github.com/Wynnventory/WynnVentory_Mod"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-foreground"
              >
                WynnVentory_Mod
              </a>{" "}
              API.
            </p>
          </div>
        </footer>
        <div className="fixed bottom-[var(--mobile-utility-dock-bottom)] right-4 z-50 xl:hidden">
          <CurrencyToggleIcon contentSide="top" />
        </div>
        <div className="fixed bottom-[var(--mobile-auth-action-bottom)] right-4 z-50 flex flex-col items-end gap-2 xl:hidden">
          {/* <Chat /> */}
          <Suspense fallback={null}>
            <AppMenu contentSide="top" />
          </Suspense>
        </div>
        <SurveyHost />
        <Toaster position="bottom-center" />
        <Analytics />
        <SpeedInsights />
      </ToolsProvider>
    </TooltipProvider>
  );
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${minecraftia.variable} antialiased`}
      >
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
          <Suspense
            fallback={
              <CurrencyProvider emeraldsPerSilverbullShare={FALLBACK_EMERALDS_PER_SILVERBULL_SHARE}>
                <LayoutShell>{children}</LayoutShell>
              </CurrencyProvider>
            }
          >
            <AsyncCurrencyProvider>
              <LayoutShell>{children}</LayoutShell>
            </AsyncCurrencyProvider>
          </Suspense>
        </ThemeProvider>
      </body>
    </html>
  );
}
