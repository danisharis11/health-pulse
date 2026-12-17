import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadEnvConfig } from "@next/env"
import type { NextConfig } from "next"

const PROJECT_DIR = path.dirname(fileURLToPath(import.meta.url))

// Support local monorepo layouts where `.env.local` sits one folder above `health-pulse/`
if (!process.env.VERCEL && !process.env.GROQ_API1 && !process.env.GROQ_API_KEY) {
  loadEnvConfig(path.resolve(PROJECT_DIR, ".."))
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    root: PROJECT_DIR,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
          },
        ],
      },
    ]
  },
}

export default nextConfig
