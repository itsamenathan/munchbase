import { execFileSync } from "node:child_process";
import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

process.env.SERWIST_SUPPRESS_TURBOPACK_WARNING = "1";

// Version stamp: the commit date and hash of the build, surfaced in the user menu.
// Docker builds pass MUNCHBASE_COMMIT/MUNCHBASE_COMMIT_DATE as build args because
// .dockerignore keeps .git out of the build context; local builds read git directly.
function gitOutput(args: string[]) {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

const appCommit = process.env.MUNCHBASE_COMMIT?.trim() || gitOutput(["rev-parse", "HEAD"]);
const appCommitDate = process.env.MUNCHBASE_COMMIT_DATE?.trim() || gitOutput(["log", "-1", "--format=%cs"]);

// An unstamped image hides the version in the UI, which is indistinguishable from
// "the deploy did not happen". Say so in the build log instead of failing silently.
if (!appCommit || !appCommitDate) {
  console.warn(
    "⚠ Munchbase version stamp is missing — the user menu will not show a version.\n" +
      "  Build with: MUNCHBASE_COMMIT=$(git rev-parse HEAD) MUNCHBASE_COMMIT_DATE=$(git log -1 --format=%cs) docker compose build\n" +
      "  (or `mise run docker:build`, which does this for you)",
  );
}

// Sent on every page and API response (not static assets or the service worker, which has its own
// CSP). These used to be set by the proxy, which Next.js traces as a separate root span per request.
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // camera=(self): the in-app camera (photo-camera.tsx) uses getUserMedia on this origin.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
  ...(process.env.NODE_ENV === "production"
    ? [
        {
          key: "Content-Security-Policy",
          value: [
            "default-src 'self'",
            "img-src 'self' data: blob: https:",
            "script-src 'self' 'unsafe-inline'",
            "style-src 'self' 'unsafe-inline'",
            "connect-src 'self' https://nominatim.openstreetmap.org",
            "font-src 'self'",
            "frame-ancestors 'none'",
          ].join("; "),
        },
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      ]
    : []),
];

const withSerwist = withSerwistInit({
  swSrc: "src/sw.ts",
  swDest: "public/sw.js",
  scope: "/",
  register: true,
  // AppShell reloads after reconnecting, once waiting changes are sent and nothing is being edited.
  reloadOnOnline: false,
  disable: process.env.NODE_ENV !== "production",
  injectionPoint: "self.__MUNCHBASE_MANIFEST",
});

const nextConfig: NextConfig = {
  output: "standalone",
  env: {
    NEXT_PUBLIC_APP_VERSION: appCommitDate,
    NEXT_PUBLIC_APP_COMMIT: appCommit,
  },
  outputFileTracingIncludes: { "/*": ["./drizzle/**/*"] },
  // Webpack bundles everything imported from instrumentation, ignoring serverExternalPackages. The
  // startup migration there reaches better-sqlite3, a native module that must load from node_modules.
  webpack: (config, { isServer, nextRuntime }) => {
    if (isServer && nextRuntime === "nodejs") {
      config.externals = [...[config.externals ?? []].flat(), { "better-sqlite3": "commonjs better-sqlite3" }];
    }
    return config;
  },
  turbopack: {},
  allowedDevOrigins: process.env.ALLOWED_DEV_ORIGINS?.split(",").map((s) => s.trim()).filter(Boolean) ?? [],
  headers: async () => [
    {
      source: "/((?!_next/static|_next/image|favicon|icons|manifest\\.json|sw\\.js).*)",
      headers: securityHeaders,
    },
    {
      source: "/icons/:path*",
      headers: [
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ],
    },
    {
      source: "/manifest.json",
      headers: [
        { key: "Content-Type", value: "application/manifest+json" },
        { key: "Cache-Control", value: "public, max-age=3600" },
      ],
    },
    {
      source: "/favicon.svg",
      headers: [
        { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
      ],
    },
    {
      source: "/sw.js",
      headers: [
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
      ],
    },
  ],
};

export default withSerwist(nextConfig);
