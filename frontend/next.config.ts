import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  images: {
    domains: ["i.pravatar.cc"],
  },
  async headers() {
    if (!process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID?.trim()) return [];

    return ["/signin", "/admin/profile", "/tenant/profile"].map(source => ({
      source,
      headers: [{ key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" }],
    }));
  },
};

export default nextConfig;
