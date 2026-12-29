export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const errorText = (e: unknown) => {
  const x = e as { shortMessage?: string; message?: string };
  return (x?.shortMessage ?? x?.message ?? String(e)).replace(/https?:\/\/[^\s"')]+/g, (u) => { try { return new URL(u).host; } catch { return "adresa"; } }).slice(0, 300); // fara chei API in loguri
};
/** bigint -> number in unitati omenesti. Doar pentru afisare si estimari, niciodata pentru sume trimise in retea. */
export const toNumber = (v: bigint, decimals: number) => {
  const base = 10n ** BigInt(decimals), whole = v / base, frac = v % base;
  return Number(whole) + Number(frac) / Number(base);
};
export const fromNumber = (v: number, decimals: number): bigint => {
  if (!Number.isFinite(v) || v <= 0) return 0n;
  const digits = Math.min(decimals, 9);
  return BigInt(Math.floor(v * 10 ** digits)) * 10n ** BigInt(decimals - digits);
};
/** Numar pentru texte citite de oameni, cu virgula zecimala. digits = cel mult atatea zecimale, min = cel putin. */
export const human = (v: number, digits = 2, min = digits) => new Intl.NumberFormat("ro-RO", { minimumFractionDigits: min, maximumFractionDigits: digits }).format(v);
/** Dolari, cu mai multe zecimale la sumele foarte mici. */
export const dollars = (v: number) => `${human(v, Math.abs(v) < 1 && v !== 0 ? 4 : 2)} $`;
/** Puncte de baza aratate ca procent. */
export const percent = (bps: number, digits = 2) => `${human(bps / 100, digits)}%`;
/** JSON care pastreaza bigint ca text zecimal. */
export const toJson = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));
export const plain = <T>(v: T): any => JSON.parse(toJson(v));
export const median = (l: number[]) => { if (!l.length) return null; const s = [...l].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : 0);
