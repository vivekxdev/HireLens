import type { NextConfig } from "next";

const isProduction = process.env.NODE_ENV === "production";
const configuredApiBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL?.trim() ?? "";

let apiOrigin = "";
let apiIsHttps = false;
if (configuredApiBaseUrl) {
  try {
    const parsed = new URL(configuredApiBaseUrl);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      apiOrigin = parsed.origin;
      apiIsHttps = parsed.protocol === "https:";
    }
  } catch {
    apiOrigin = "";
  }
}

const connectSrc = Array.from(
  new Set(
    [
      "'self'",
      apiOrigin,
      ...(!isProduction ? ["http://localhost:8000", "http://127.0.0.1:8000"] : []),
    ].filter(Boolean)
  )
).join(" ");

const scriptSrc = isProduction
  ? "script-src 'self' 'unsafe-inline'"
  : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

const contentSecurityPolicy = [
  "default-src 'self'",
  scriptSrc,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src ${connectSrc}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  ...(isProduction && apiIsHttps
    ? [
        {
          key: "Strict-Transport-Security",
          value: "max-age=31536000; includeSubDomains",
        },
      ]
    : []),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: {
    position: "bottom-right",
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
