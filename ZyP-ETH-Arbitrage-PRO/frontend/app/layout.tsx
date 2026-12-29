import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/Shell";
import { DataProvider } from "@/lib/data";
import "./globals.css";

export const metadata: Metadata = { title: { default: "ZyP Control Center", template: "%s | ZyP Control Center" }, description: "ZyP ETH Arbitrage PRO: starea motorului, piața, profitul realizat și istoricul.", robots: { index: false }, appleWebApp: { capable: true, title: "ZyP", statusBarStyle: "black" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#070a12" };
export default function Layout({ children }: { children: ReactNode }) { return <html lang="ro"><body><DataProvider><Shell>{children}</Shell></DataProvider></body></html>; }
