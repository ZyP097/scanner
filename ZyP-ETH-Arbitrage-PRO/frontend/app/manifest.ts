import type { MetadataRoute } from "next";
export const dynamic = "force-static";
const base = process.env.BASE_PATH ?? "";
/** Pe iPad: Partajeaza, apoi „Adauga pe ecranul principal”, si se deschide ca o aplicatie. */
export default function manifest(): MetadataRoute.Manifest {
  return { name: "ZyP Control Center", short_name: "ZyP", description: "Starea motorului ZyP ETH Arbitrage PRO", start_url: `${base}/`, scope: `${base}/`, display: "standalone", background_color: "#070a12", theme_color: "#070a12", lang: "ro", icons: [192, 512].map((s) => ({ src: `${base}/icon-${s}.png`, sizes: `${s}x${s}`, type: "image/png" })) };
}
