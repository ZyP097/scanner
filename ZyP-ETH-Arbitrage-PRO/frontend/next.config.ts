import type { NextConfig } from "next";

// STATIC_EXPORT=1 produce pagini statice (pentru GitHub Pages sau orice server de fisiere); altfel rulam cu "next start".
const isStatic = process.env.STATIC_EXPORT === "1";
const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  basePath: process.env.BASE_PATH || undefined,
  trailingSlash: isStatic,
  images: { unoptimized: true },
  ...(isStatic ? { output: "export" } : {
    ...(process.env.STANDALONE === "1" ? { output: "standalone" as const } : {}),
    async headers() {
      return [{ source: "/:path*", headers: [
        { key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "no-referrer" }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ] }];
    },
  }),
};
export default config;
