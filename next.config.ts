import type { NextConfig } from "next";

// Names this build, so that what a page keeps in the browser can tell which build made it. Not a secret: the id of the commit where the host gives one, else the time of the build.
const build = process.env.APP_BUILD || (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 12) || process.env.VERCEL_DEPLOYMENT_ID || `local-${Date.now().toString(36)}`;

const nextConfig: NextConfig = {
  /* config options here */
  env: { APP_BUILD: build },
  cacheComponents: true,
  partialPrefetching: true,
  // Pages that a virtual board serves run in a frame that is shut off. This keeps them from taking that frame to a real server.
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-src 'self'" }] }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
