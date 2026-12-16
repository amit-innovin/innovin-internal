import type { Metadata, Viewport } from "next";
import { Figtree } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Usage } from "@/components/usage";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import "./m3.css";

// The Material 3 rebuild: Figtree for everything.
const figtree = Figtree({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-figtree" });

export const metadata: Metadata = {
  title: "Inhouse",
  // Setting icons here replaces Next's automatic link to app/icon.svg, so list it again for
  // sharp tabs. app/favicon.ico is still linked automatically and covers every other browser.
  icons: { icon: { url: "/icon.svg", type: "image/svg+xml" }, apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "Inhouse", statusBarStyle: "default" },
  description: "Simple tools for everyday needs. Built for our team.",
};

// viewportFit: "cover" lets the app use the whole screen when installed to a phone home
// screen; the safe-area insets then become real values the bars can pad against.
export const viewport: Viewport = { themeColor: "#F1F4FA", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={cn("font-sans", figtree.variable)}>
      <body className="antialiased">
        <Providers>
          <Usage />
          <TooltipProvider delayDuration={200}>
            {children}
          </TooltipProvider>
        </Providers>
        <Toaster richColors closeButton />
      </body>
    </html>
  );
}
