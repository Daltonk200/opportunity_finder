import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: { unoptimized: true }, // all pictures are SVG files, so the image resizer (sharp) stays off
  poweredByHeader: false,
  // Nobody may show this site inside theirs and trick people into clicking. Screenshots have stricter rules of their own.
  headers: async () => [{ source: "/((?!api/shots).*)", headers: [
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
    { key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  ] }],
  experimental: {
    serverActions: { bodySizeLimit: "3mb" }, // three shrunk screenshots
    staleTimes: { dynamic: 300 }, // seconds a visited page is remembered; saving something empties it (actions.ts)
  },
};

export default nextConfig;
