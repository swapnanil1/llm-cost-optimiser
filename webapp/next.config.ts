import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the bundle lean: no experimental features, no unnecessary polyfills.
  poweredByHeader: false,
};

export default nextConfig;