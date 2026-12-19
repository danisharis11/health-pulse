import type { Metadata, Viewport } from "next"
import { Geist, JetBrains_Mono } from "next/font/google"
import { Toaster } from "sonner"

import "./globals.css"
import { cn } from "cn"
import { ThemeProvider } from "@/components/theme-provider"

const fontSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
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
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F9F8" },
    { media: "(prefers-color-scheme: dark)", color: "#0F1313" },
  ],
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
      className={cn("antialiased", fontSans.variable, jetbrainsMono.variable)}
    >
      <body className="min-h-dvh bg-background font-sans text-sm leading-6 text-foreground">
        <ThemeProvider defaultTheme="light" enableSystem={false}>
          {children}
          <Toaster
            position="bottom-left"
            offset={{ bottom: 20, left: 20 }}
            mobileOffset={{ bottom: 76, left: 12, right: 12 }}
            duration={3200}
            visibleToasts={2}
            closeButton
            toastOptions={{
              classNames: {
                closeButton:
                  "max-sm:!size-11 max-sm:!min-h-11 max-sm:!min-w-11 sm:!size-7 sm:!min-h-7 sm:!min-w-7",
              },
              style: {
                background: "var(--card)",
                border: "1px solid var(--border)",
                color: "var(--foreground)",
                borderRadius: "10px",
                fontSize: "13.5px",
                maxWidth: "360px",
                boxShadow: "0 10px 24px -8px rgba(0, 0, 0, 0.16)",
              },
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  )
}
