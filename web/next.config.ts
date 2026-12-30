import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: { unoptimized: true }, // all pictures are SVG files, so the image resizer (sharp) stays off
  experimental: {
    serverActions: { bodySizeLimit: "3mb" }, // three shrunk screenshots
    staleTimes: { dynamic: 300 }, // seconds a visited page is remembered; saving something empties it (actions.ts)
  },
};

export default nextConfig;
