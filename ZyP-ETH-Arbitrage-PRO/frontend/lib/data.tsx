"use client";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { AiReport, Analytics, Checklist, EventRow, MarketRow, Opportunity, Overview, PoolRow, SettingsView, Transaction } from "./types";

const API = (process.env.NEXT_PUBLIC_API_URL ?? "").replace(/\/$/, ""), SNAPSHOT = (process.env.NEXT_PUBLIC_SNAPSHOT_URL ?? "").replace(/\/$/, "");
interface Data { overview?: Overview; market?: MarketRow[]; opportunities?: Opportunity[]; transactions?: Transaction[]; analytics?: Analytics; ai?: AiReport; pools?: PoolRow[]; events?: EventRow[]; settings?: SettingsView; checklist?: Checklist }
interface Store extends Data {
  /** live = conectat direct la motor; snapshot = ultima rulare salvata, numai citire */
  source: "live" | "snapshot"; connected: boolean; error: string | null; now: number; admin: boolean; setToken: (t: string) => void; refresh: () => void;
  act: (method: "PUT" | "POST", path: string, body?: unknown) => Promise<{ ok: boolean; data: any }>;
}
const Context = createContext<Store | null>(null);
export const useData = () => { const c = useContext(Context); if (!c) throw new Error("Lipseste DataProvider"); return c; };
// "same-origin": dashboardul si motorul stau in spatele aceluiasi server (cum face docker-compose.yml)
const LIVE_ONLY = !SNAPSHOT || !!API, base = API === "same-origin" ? (typeof window === "undefined" ? "" : window.location.origin) : API || "http://localhost:4000";

export function DataProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>({}), [connected, setConnected] = useState(false), [error, setError] = useState<string | null>(null), [now, setNow] = useState(0);
  const [token, setToken] = useState(""); // numai in memorie: nu se salveaza in browser
  const source = LIVE_ONLY ? "live" : "snapshot", merge = useCallback((d: Data) => setData((p) => ({ ...p, ...d })), []);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1_000); return () => clearInterval(t); }, []);

  const load = useCallback(async () => {
    const get = async (name: string, path: string) => { const r = await fetch(source === "live" ? base + path : `${SNAPSHOT}/${name}.json?t=${Math.floor(Date.now() / 60_000)}`, { cache: "no-store" }); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
    const wanted: [keyof Data, string, string][] = [["overview", "overview", "/api/overview"], ["market", "market", "/api/market"], ["opportunities", "opportunities", "/api/opportunities?limit=200"], ["transactions", "transactions", "/api/transactions"], ["analytics", "analytics", "/api/analytics"], ["ai", "ai", "/api/ai"], ["pools", "pools", "/api/pools"], ["events", "events", "/api/events"], ["settings", "settings", "/api/settings"], ["checklist", "checklist", "/api/live/checklist"]];
    const results = await Promise.allSettled(wanted.map(([, n, p]) => get(n, p))), next: Data = {};
    results.forEach((r, i) => { if (r.status === "fulfilled") (next as any)[wanted[i][0]] = wanted[i][0] === "market" ? r.value.rows : r.value; });
    merge(next); const first = results[0].status === "fulfilled"; if (source === "snapshot") setConnected(first);
    setError(first ? null : source === "live" ? `Motorul nu răspunde la ${base}. Verifică dacă backend-ul este pornit.` : "Ultima rulare nu a putut fi citită. Reîncarcă pagina peste un minut.");
  }, [merge, source]);
  useEffect(() => { void load(); const t = setInterval(() => void load(), source === "live" ? 15_000 : 60_000); return () => clearInterval(t); }, [load, source]);

  const socket = useRef<WebSocket | null>(null);
  useEffect(() => {
    if (source !== "live") return;
    let stop = false, wait = 1_000, timer: ReturnType<typeof setTimeout>;
    const open = () => {
      const ws = new WebSocket(base.replace(/^http/, "ws") + "/ws"); socket.current = ws;
      ws.onopen = () => { wait = 1_000; setConnected(true); setError(null); };
      ws.onmessage = (m) => { const f = JSON.parse(m.data); if (f.type === "state") merge({ overview: f.overview, market: f.market }); };
      ws.onclose = () => { setConnected(false); if (!stop) { timer = setTimeout(open, wait); wait = Math.min(30_000, wait * 2); } };
    };
    open(); return () => { stop = true; clearTimeout(timer); socket.current?.close(); };
  }, [merge, source]);

  const act = useCallback(async (method: "PUT" | "POST", path: string, body?: unknown) => {
    try {
      const r = await fetch(base + path, { method, headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), "x-admin-token": token }, body: body === undefined ? undefined : JSON.stringify(body) }), d = await r.json().catch(() => ({}));
      void load(); return { ok: r.ok, data: d };
    } catch { return { ok: false, data: { error: "Motorul nu răspunde" } }; }
  }, [load, token]);
  const value = useMemo<Store>(() => ({ ...data, source, connected, error, now, admin: !!token && source === "live", setToken, refresh: () => void load(), act }), [data, source, connected, error, now, token, load, act]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
