import type { Metadata, Viewport } from "next"
import { JetBrains_Mono, Public_Sans } from "next/font/google"
import { Toaster } from "sonner"

import "./globals.css"
import { TooltipProvider } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

const publicSans = Public_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-public-sans",
  display: "swap",
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-jetbrains-mono",
  display: "swap",
})

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

export const metadata: Metadata = {
  title: "HealthPulse | Harmoni Care Polyclinic Network (Group 18)",
  description:
    "Integrated Telemedicine, Clinical Pre-Triage and Electronic Medical Record (EMR) Proof-of-Concept by VitaSync Consultancy (Group 18) for Harmoni Care Polyclinic Network.",
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "light antialiased",
        publicSans.variable,
        jetbrainsMono.variable
      )}
    >
      <body className="min-h-screen bg-background font-sans text-sm leading-6 text-foreground">
        <TooltipProvider delay={200}>
          {children}
          <Toaster
            position="top-right"
            offset={68}
            duration={3000}
            visibleToasts={2}
            toastOptions={{
              style: {
                background: "var(--card)",
                border: "1px solid var(--border)",
                color: "var(--foreground)",
                borderRadius: "8px",
                fontSize: "13.5px",
                maxWidth: "380px",
                boxShadow: "0 10px 24px -8px rgba(24, 24, 27, 0.12)",
              },
            }}
          />
        </TooltipProvider>
      </body>
    </html>
  )
}
