import type { NextConfig } from "next";

const API_URL = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  // End-to-end tests build into their own directory so they never disturb `next dev` or a normal build.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@commercehub/contracts"],

  /**
   * The browser only ever talks to this origin; `/api/*` is forwarded to the API server.
   * That keeps the session cookie first-party (browsers increasingly block third-party
   * cookies) and means the API never needs to be opened to cross-origin browser calls.
   */
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/:path*` }];
  },
};

export default nextConfig;
