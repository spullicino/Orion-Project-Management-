import type { NextConfig } from "next";

/**
 * Content Security Policy (production): only this site, your Supabase project and
 * Google profile photos may supply scripts, data and images.
 */
function contentSecurityPolicy() {
  const supabase = (() => {
    try {
      return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").origin;
    } catch {
      return "";
    }
  })();
  const ws = supabase.replace(/^http/, "ws");
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${supabase} https://*.googleusercontent.com`,
    "font-src 'self' data:",
    `connect-src 'self' ${supabase} ${ws}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join("; ");
}

// Cache Components is intentionally OFF: every screen in this app is personal
// (it depends on who is signed in and their level), so pages render per request.
const nextConfig: NextConfig = {
  // Identifies this build, so open apps can notice a newer version ("tap to update").
  env: { NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || String(Date.now()) },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
  // Team overview became Today's Crew / Company view (each opens on the view for their role).
  async redirects() {
    return [{ source: "/overview", destination: "/home", permanent: false }];
  },
  async headers() {
    return [
      {
        // The service worker must always be fetched fresh so updates reach every phone.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          ...(process.env.NODE_ENV === "production" ? [{ key: "Content-Security-Policy", value: contentSecurityPolicy() }] : []),
        ],
      },
      {
        // A client's quote link (25B/25C): never indexed, and the token never leaks in a Referer header.
        // (The page itself is dynamic, so Next sends no-store; the service worker never keeps /q offline.)
        source: "/q/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
