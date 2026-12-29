"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { useData } from "@/lib/data";
import { ago, MODE } from "@/lib/format";
import { Button } from "./ui";

const icon = (d: string) => <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const PAGES = [
  { href: "/", label: "Acum", icon: icon("M3 12h4l3 7 4-14 3 7h4") },
  { href: "/scanner", label: "Piață", icon: icon("M12 4v16M5 8h14M5 8l-2.5 6h5zM19 8l-2.5 6h5z") },
  { href: "/analytics", label: "Profit", icon: icon("M4 20V10M10 20V4M16 20v-7M21 20H3") },
  { href: "/history", label: "Istoric", icon: icon("M4 6h16M4 12h16M4 18h10") },
  { href: "/ai", label: "AI", icon: icon("M6 6a2 2 0 1 0 .01 0M18 6a2 2 0 1 0 .01 0M12 17a2 2 0 1 0 .01 0M7.5 9.5l3.3 6.4M16.500 9.500l-3.300 6.400M8.500 8h7") },
  { href: "/settings", label: "Setări", icon: icon("M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5") },
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname().replace(/\/$/, "") || "/", d = useData(), o = d.overview, [asking, setAsking] = useState(false), [answer, setAnswer] = useState<string | null>(null);
  const age = o ? d.now - (d.source === "live" ? o.scanner.lastScanAt : o.now) : 0, stopped = o?.breaker.emergencyStop || o?.breaker.open;
  const stop = async () => { const r = await d.act("POST", stopped ? "/api/resume" : "/api/emergency-stop"); setAnswer(r.ok ? null : r.data.error ?? "Nu a mers"); if (r.ok) setAsking(false); };
  const link = (p: (typeof PAGES)[number], small: boolean) => {
    const active = path === p.href;
    return <Link key={p.href} href={p.href} aria-current={active ? "page" : undefined} className={small ? `flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[12px] ${active ? "text-cyan" : "text-soft"}` : `flex min-h-11 items-center gap-3 rounded-md px-3 ${active ? "bg-raised font-semibold text-cyan" : "text-soft hover:text-ink"}`}>{p.icon}<span>{p.label}</span></Link>;
  };
  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[216px_minmax(0,1fr)]">
      <a href="#continut" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-cyan focus:px-3 focus:py-2 focus:text-ground">Sari la conținut</a>
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line px-4 pb-4 pt-1.5 lg:flex">
        <Brand /><nav aria-label="Secțiuni" className="mt-6 grid gap-1">{PAGES.map((p) => link(p, false))}</nav>
        <p className="mt-auto text-[11px] leading-relaxed tracking-wide text-dim">PRECISION.<br />AUTOMATION.<br />ARBITRAGE.</p>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 border-b border-line bg-ground/95 backdrop-blur">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1 sm:px-6 lg:min-h-14">
            <div className="lg:hidden"><Brand compact /></div>
            {o && <span className={`rounded px-2 py-1 text-[13px] font-semibold leading-none ${o.mode === "LIVE" ? "bg-cyan text-ground" : "bg-violet text-ink"}`}>{MODE[o.mode]}</span>}
            <p className={`ml-auto text-right text-[13px] text-soft ${d.admin ? "max-sm:hidden" : ""}`}>{!o ? "Se încarcă" : d.source === "live" ? (d.connected ? <>Bloc <span className="num">{o.scanner.block ?? "?"}</span>, {ago(o.scanner.lastScanAt, d.now)}</> : "Reconectare la motor") : <>Ultima rulare: {ago(o.now, d.now)}</>}</p>
            {d.source === "live" && d.admin && (asking ? <span className="flex items-center gap-2 max-sm:ml-auto"><Button tone="danger" onClick={stop}>{stopped ? "Da, repornește" : "Da, oprește"}</Button><Button onClick={() => { setAsking(false); setAnswer(null); }}>Renunță</Button></span> : <span className="max-sm:ml-auto"><Button tone={stopped ? "main" : "danger"} onClick={() => setAsking(true)}>{stopped ? "Repornește execuția" : "Oprire de urgență"}</Button></span>)}
          </div>
          {answer && <p role="alert" className="border-t border-line px-4 py-2 text-[14px] text-loss-ink sm:px-6">{answer}</p>}
          {stopped && <p role="status" className="border-t border-line bg-loss/15 px-4 py-2 text-[14px] sm:px-6">Execuția este oprită: {o?.breaker.reason ?? "oprire de urgență"}. Scanarea continuă.</p>}
        </header>
        <main id="continut" className="mx-auto max-w-[1240px] px-4 pb-28 pt-6 sm:px-6 lg:pb-12">
          {d.error && <p role="alert" className="mb-5 rounded-lg border border-loss/60 bg-loss/10 px-4 py-3">{d.error}</p>}
          {d.source === "snapshot" && o && age > 6 * 3_600_000 && <p className="mb-5 rounded-lg bg-panel px-4 py-3 text-soft">Datele sunt din ultima rulare a motorului, {ago(o.now, d.now)}. Pentru date continue, motorul trebuie să ruleze pe un server.</p>}
          {children}
        </main>
      </div>
      <nav aria-label="Secțiuni" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-ground pb-[env(safe-area-inset-bottom)] lg:hidden">{PAGES.map((p) => link(p, true))}</nav>
    </div>
  );
}
function Brand({ compact = false }: { compact?: boolean }) {
  return <Link href="/" className="inline-flex min-h-11 items-center gap-2"><span className="text-[21px] font-extrabold tracking-tight">ZyP</span><span className={`text-soft ${compact ? "hidden text-[13px] sm:inline" : "text-[14px]"}`}>Control Center</span></Link>;
}
