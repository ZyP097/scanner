const nf = (min: number, max = min) => new Intl.NumberFormat("ro-RO", { minimumFractionDigits: min, maximumFractionDigits: max });
const minus = (s: string) => s.replace("-", "−"); // semnul minus adevarat, lat cat cifrele
/** Sume in dolari: cate zecimale sunt utile la marimea respectiva. */
export const usd = (v: number | null | undefined, sign = false) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "necunoscut";
  const a = Math.abs(v), d = a === 0 ? 2 : a < 0.01 ? 4 : a < 1 ? 3 : a < 10_000 ? 2 : 0;
  return minus(`${sign && v > 0 ? "+" : ""}${nf(d).format(v)} $`);
};
export const num = (v: number | null | undefined, max = 0) => (v === null || v === undefined ? "necunoscut" : minus(nf(0, max).format(v)));
export const compact = (v: number | null | undefined) => (v === null || v === undefined ? "necunoscut" : v >= 1e6 ? `${nf(0, 1).format(v / 1e6)} mil. $` : v >= 1e4 ? `${nf(0).format(v / 1e3)} mii $` : `${nf(0).format(v)} $`);
/** Puncte de baza aratate ca procente: 1 bps = 0,01%. */
export const pct = (bps: number | null | undefined, sign = false) => (bps === null || bps === undefined ? "necunoscut" : minus(`${sign && bps > 0 ? "+" : ""}${nf(2, 3).format(bps / 100)}%`));
export const share = (v: number | null | undefined) => (v === null || v === undefined ? "necunoscut" : `${nf(0).format(v * 100)}%`);
export const amount = (v: number, symbol: string) => `${nf(0, symbol.startsWith("USD") || symbol === "DAI" ? 2 : 5).format(v)} ${symbol}`;
export const time = (t: number) => new Date(t).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const stamp = (t: number) => new Date(t).toLocaleString("ro-RO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
export const ago = (t: number, now = Date.now()) => { const s = Math.max(0, Math.round((now - t) / 1000)); return s < 5 ? "acum" : s < 60 ? `acum ${s} s` : s < 3600 ? `acum ${Math.round(s / 60)} min` : s < 172_800 ? `acum ${Math.round(s / 3600)} h` : `acum ${Math.round(s / 86_400)} zile`; };
export const span = (ms: number | null | undefined) => (ms === null || ms === undefined ? "necunoscut" : ms < 1_000 ? `${Math.round(ms)} ms` : ms < 120_000 ? `${nf(0, 1).format(ms / 1000)} s` : ms < 7_200_000 ? `${Math.round(ms / 60_000)} min` : `${nf(0, 1).format(ms / 3_600_000)} h`);
export const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-6)}`;
export const DEX: Record<string, string> = { UNISWAP_V3: "Uniswap V3", CAMELOT_V2: "Camelot V2", CAMELOT_V3: "Camelot V3", CAMELOT_V4: "Camelot V4" };
export const STRATEGY: Record<string, string> = { DIRECT: "Directă", REVERSE: "Inversă", TRIANGULAR: "Triunghiulară", MULTI_HOP: "Cu mai multe schimburi", MULTI_POOL: "Între fonduri ale aceluiași DEX" };
export const MODE: Record<string, string> = { SIMULATION: "Simulare", TEST: "Test pe rețea locală", LIVE: "Live" };
export const OUTCOME: Record<string, string> = { DETECTED: "Detectată", SIMULATED: "Trecută, doar simulată", REJECTED: "Respinsă", APPROVED: "Aprobată", SUBMITTED: "Trimisă", CONFIRMED: "Confirmată", FAILED: "Eșuată", EXPIRED: "Expirată", SUCCESS: "Reușită", REVERTED: "Anulată în rețea", PENDING: "În așteptare", DROPPED: "Neconfirmată", REPLACED: "Înlocuită" };
