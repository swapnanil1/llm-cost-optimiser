import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Only the delivery mode is public. Never bundle the sender or API key.
  env: {
    REPORT_EMAIL_MODE: !process.env.RESEND_API_KEY || !process.env.EMAIL_FROM?.trim()
      ? "off"
      : /@resend\.dev>?$/i.test(process.env.EMAIL_FROM.trim()) ? "test" : "enabled",
  },
  poweredByHeader: false,
};

export default nextConfig;
