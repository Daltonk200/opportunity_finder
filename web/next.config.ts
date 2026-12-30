import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: { unoptimized: true }, // all pictures are SVG files, so the image resizer (sharp) stays off
  experimental: { serverActions: { bodySizeLimit: "3mb" } }, // three shrunk screenshots
};

export default nextConfig;
