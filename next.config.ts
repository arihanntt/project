import type { NextConfig } from "next";

const isStaticLocalOnly = process.env.STEALTHDROP_STATIC_EXPORT === "1";

const nextConfig: NextConfig = {
  ...(isStaticLocalOnly
    ? {
        output: "export",
        basePath: "/project",
        assetPrefix: "/project/",
      }
    : {}),
  // Allow large image processing in browser (no server-side image optimization needed)
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
