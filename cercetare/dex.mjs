// Descifrarea evenimentelor si gasirea arbitrajelor dintr-un sir de evenimente ordonate. Fara retea: aceeasi logica ruleaza si pe mostra locala.
import { ethers, TOPIC, SWAPKIND } from "./lib.mjs";
export const WETH = "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", ZERO = "0x" + "0".repeat(40), PM = "0x360e68faccca8ca495c1b759fd9eee466db9fb32", BALV2 = "0xba12222222228d8ba445958a75a0704d566bf2c8", BALV3 = "0xba1333333333a1ba1108e8412f11850a5c319ba9";
export const WETHUSDC = "0xc6962004f452be9203591991d15f6b388e09e8d0"; // Uniswap V3 0,05%: pretul ETH in dolari la fiecare moment
const hx = (d, i) => d.slice(2 + 64 * i, 66 + 64 * i), U = (d, i) => { const h = hx(d, i); return h ? Number(BigInt("0x" + h)) : 0; }, S = (d, i) => { const h = hx(d, i); return h ? Number(BigInt.asIntN(256, BigInt("0x" + h))) : 0; }, A = (d, i) => "0x" + hx(d, i).slice(24), T = (t) => "0x" + t.slice(26);
const M = (1n << 128n) - 1n, i128 = (v) => Number(BigInt.asIntN(128, v)), big = (d, i) => BigInt("0x" + (hx(d, i) || "0"));
export const norm = (t) => (t === ZERO || t === "0x" + "e".repeat(40) ? WETH : t);
const Q96 = 2 ** 96;
/** Un eveniment -> {k: fel, p: cheia fondului, s: este schimb, i0,i1: indicii tokenurilor in fond, t0,t1: tokenurile daca sunt in eveniment, a0,a1: ce a castigat fondul, sp,L: starea dupa} */
export function decode(l) {
  const k0 = TOPIC.get(l.topics[0]); if (!k0) return null;
  const a = l.address.toLowerCase(), d = l.data, t = l.topics; let k = k0;
  const e = { k, p: a, s: SWAPKIND.has(k0), i0: 0, i1: 1, a0: 0, a1: 0 };
  switch (k0) {
    case "v2": case "sol": e.a0 = U(d, 0) - U(d, 2); e.a1 = U(d, 1) - U(d, 3); break;
    case "v3": case "v3x": case "cake": case "integral": e.a0 = S(d, 0); e.a1 = S(d, 1); e.sp = U(d, 2) / Q96; e.L = U(d, 3); e.tick = S(d, 4); break;
    case "v4": case "inf": if (k0 === "v4" && a !== PM) return null; e.p = t[1]; e.a0 = -S(d, 0); e.a1 = -S(d, 1); e.sp = U(d, 2) / Q96; e.L = U(d, 3); e.tick = S(d, 4); e.fee = U(d, 5); break;
    case "bal2": if (a !== BALV2) return null; e.p = t[1]; e.t0 = T(t[2]); e.t1 = T(t[3]); e.a0 = U(d, 0); e.a1 = -U(d, 1); break;
    case "gmx": case "bal3": if (t.length === 4) { e.k = "bal3"; e.p = T(t[1]); e.t0 = T(t[2]); e.t1 = T(t[3]); e.a0 = U(d, 0); e.a1 = -U(d, 1); } else { e.k = "gmx"; e.t0 = A(d, 1); e.t1 = A(d, 2); e.a0 = U(d, 3); e.a1 = -U(d, 5); } break;
    case "curve": case "curve2": case "curve3": e.i0 = U(d, 0); e.i1 = U(d, 2); e.a0 = U(d, 1); e.a1 = -U(d, 3); break;
    case "lb": { const i = big(d, 1), o = big(d, 2); e.a0 = Number(i & M) - Number(o & M); e.a1 = Number(i >> 128n) - Number(o >> 128n); break; }
    case "lb20": { const y = U(d, 0) === 1; e.a0 = y ? U(d, 1) + U(d, 4) : -U(d, 2); e.a1 = y ? -U(d, 2) : U(d, 1) + U(d, 4); break; }
    case "fluid": { const z = U(d, 0) === 1; e.a0 = z ? U(d, 1) : -U(d, 2); e.a1 = z ? -U(d, 2) : U(d, 1); break; }
    case "metric": { const v = big(d, 1); e.a0 = i128(v >> 128n); e.a1 = i128(v & M); break; }
    case "woo": e.t0 = T(t[1]); e.t1 = T(t[2]); e.a0 = U(d, 0); e.a1 = -U(d, 1); break;
    case "dodo": e.t0 = A(d, 0); e.t1 = A(d, 1); e.a0 = U(d, 2); e.a1 = -U(d, 3); break;
    case "wombat": e.t0 = A(d, 0); e.t1 = A(d, 1); e.a0 = U(d, 2); e.a1 = -U(d, 3); break;
    case "mav": { const z = U(d, 3) === 1; e.a0 = z ? U(d, 6) : -U(d, 7); e.a1 = z ? -U(d, 7) : U(d, 6); break; }
    case "smardex": e.a0 = S(d, 0); e.a1 = S(d, 1); break;
    case "clipper": e.t0 = T(t[1]); e.t1 = T(t[2]); e.a0 = U(d, 0); e.a1 = -U(d, 1); break;
    case "curveU": case "saddle": case "pendle": case "mav1": e.odd = true; break; // tokenurile nu se pot afla simplu
    // schimbari de stare fara schimb de tokenuri
    case "sync": case "syncS": e.x = U(d, 0); e.y = U(d, 1); break;
    case "mint3": e.dL = U(d, 1); e.lo = S(t[2] ? t[2] : "0x0", 0); e.hi = S(t[3] ? t[3] : "0x0", 0); break;
    case "burn3": case "burn3i": e.dL = -U(d, 0); if (!e.dL) return null; e.lo = S(t[2], 0); e.hi = S(t[3], 0); break; // arderea cu zero doar aduna taxe, nu schimba fondul
    case "mod4": if (a !== PM) return null; e.p = t[1]; e.lo = S(d, 0); e.hi = S(d, 1); e.dL = S(d, 2); if (!e.dL) return null; break;
    case "balCh": e.p = t[1]; break;
    case "bal3In": case "bal3Out": e.p = T(t[1]); break;
  }
  if (e.t0) { e.t0 = norm(e.t0); e.t1 = norm(e.t1); }
  if (e.s) e.from = k0 === "v4" || k0 === "inf" ? T(t[2]) : ["bal2", "bal3", "gmx", "woo", "dodo", "fluid", "mav", "wombat", "clipper"].includes(k0) ? null : t[1] ? T(t[1]) : null;
  return e;
}
export const V3LIKE = new Set(["v3", "v3x", "cake", "integral", "v4", "inf"]), V2LIKE = new Set(["v2", "sol"]);
/** Fonduri al caror pret se misca si fara eveniment in fond (cotatii din oracol): vechimea ocaziei nu se poate citi din evenimente. */
export const PROP = new Set(["metric", "woo", "dodo", "clipper", "gmx"]);

const HIST = 96;
export class World {
  /** pools: Map cheie -> {tokens:[...], fee} ; ethPx: ultimul pret ETH */
  constructor(pools) { this.pools = pools; this.st = new Map(); this.ethPx = 0; this.n = { tx: 0, multi: 0, pure: 0, near: 0, odd: 0, swaps: 0 }; this.senders = new Map(); }
  state(p) { let s = this.st.get(p); if (!s) this.st.set(p, (s = { cur: null, h: [], last: null, g: null })); return s; }
  /** Trece evenimentele unei tranzactii prin starea fondurilor. */
  apply(evs, b, i, hash) {
    for (const e of evs) {
      const s = this.state(e.p); let c = s.cur;
      if (e.x !== undefined) c = { x: e.x, y: e.y, v2: true };
      else if (e.sp) { const n = { sp: e.sp, L: e.L, tick: e.tick, x: e.L / e.sp, y: e.L * e.sp }; // taxa efectiva, cand lichiditatea nu s-a schimbat pe drum
        if (c && c.L === e.L && e.a0 && e.a1) { const inn = e.a0 > 0 ? e.a0 : e.a1, dv = e.a0 > 0 ? n.x - c.x : n.y - c.y, g = dv / inn; if (g > 0.85 && g <= 1.0000001) (s.g ??= [null, null])[e.a0 > 0 ? 0 : 1] = Math.min(1, g); } c = n; }
      else if (e.dL && c && c.sp) { if (c.tick >= e.lo && c.tick < e.hi) { const L = Math.max(0, c.L + e.dL); c = { ...c, L, x: L / c.sp, y: L * c.sp }; } }
      else if (!e.s && !e.dL) c = V2LIKE.has(e.k) ? c : null;
      if (e.p === WETHUSDC && c?.sp) this.ethPx = c.sp * c.sp * 1e12;
      if (c !== s.cur || e.s || e.dL || e.x !== undefined) { const top = s.h[s.h.length - 1]; if (top && top.b === b && top.i === i) top.c = c; else { s.h.push({ b, i, c }); if (s.h.length > HIST) s.h.shift(); } }
      s.cur = c; s.last = { b, i, h: hash, k: e.k };
    }
  }
  legs(e) { const P = this.pools.get(e.p); const t0 = e.t0 ?? P?.tokens?.[e.i0], t1 = e.t1 ?? P?.tokens?.[e.i1]; return t0 && t1 ? [t0, t1] : null; }
  /** O tranzactie intreaga. Intoarce arbitrajul candidat sau null. Trebuie chemata in ordinea lantului, inainte de apply (o cheama singura la sfarsit). */
  tx(evs, b, i, hash, li) {
    const sw = evs.filter((e) => e.s); let out = null;
    if (sw.length) { this.n.tx++; this.n.swaps += sw.length; }
    if (sw.length > 1 && new Set(sw.map((e) => e.p)).size > 1) {
      this.n.multi++; const net = new Map(), gross = new Map(); let odd = false; const legs = [];
      for (const e of sw) { const l = e.odd ? null : this.legs(e); if (!l) { odd = true; continue; } legs.push([e, l]); for (const [t, v] of [[l[0], e.a0], [l[1], e.a1]]) { net.set(t, (net.get(t) ?? 0) + v); gross.set(t, (gross.get(t) ?? 0) + Math.abs(v)); } }
      if (odd) this.n.odd++;
      else {
        let pay = 0, get = 0, near = true; const nets = [];
        for (const [t, v] of net) { const g = gross.get(t); if (Math.abs(v) <= Math.max(3, g * 1e-7)) continue; nets.push([t, -v]); if (v > 0) { pay++; if (v > g * 0.02) near = false; } else get++; }
        if (get && (!pay || near)) { this.n[pay ? "near" : "pure"]++; out = this.arb(sw, legs, nets, pay ? "N" : "P", b, i, hash, li, gross); }
      }
      for (const f of new Set(sw.map((e) => e.from).filter(Boolean))) { let o = this.senders.get(f); if (!o) this.senders.set(f, (o = [0, 0, 0, null])); o[0]++; if (out) o[1]++; else if (odd) o[2]++; else if (!o[3]) o[3] = hash; }
    }
    this.apply(evs, b, i, hash);
    return out;
  }
  arb(sw, legs, nets, kind, b, i, hash, li, gross) {
    const keys = [...new Set(sw.map((e) => e.p))]; let last = null, seen = 0;
    for (const p of keys) { const s = this.st.get(p)?.last; if (s) { seen++; if (!last || s.b > last.b || (s.b === last.b && s.i > last.i)) last = { ...s, p }; } }
    const o = { h: hash, b, i, li, kind, eth: this.ethPx, nets, legs: legs.map(([e, l]) => (e.a0 > 0 || e.a1 < 0 ? [e.p, l[0], l[1], e.a0, -e.a1] : [e.p, l[1], l[0], e.a1, -e.a0])), keys, last, all: seen === keys.length, prop: sw.some((e) => PROP.has(e.k)) };
    o.gap = this.gap(sw, legs, b, i); return o;
  }
  /** Cat de demult era castig pe traseu: refac castigul optim din starea fondurilor inaintea fiecarei schimbari anterioare. Doar pentru cicluri simple prin fonduri V2/V3/V4. */
  gap(sw, legs, b, i) {
    if (legs.length > 5 || new Set(sw.map((e) => e.p)).size !== sw.length) return null;
    const hops = []; for (const [e, l] of legs) { if (!V3LIKE.has(e.k) && !V2LIKE.has(e.k)) return null; const z = e.a0 > 0; const s = this.st.get(e.p); if (!s?.cur?.x) return null;
      const inn = z ? e.a0 : e.a1, outt = z ? -e.a1 : -e.a0, X = z ? s.cur.x : s.cur.y, Y = z ? s.cur.y : s.cur.x; let g;
      if (e.sp && s.cur.L === e.L) g = (z ? e.L / e.sp - s.cur.x : e.L * e.sp - s.cur.y) / inn; else if (V2LIKE.has(e.k)) g = (outt * X) / (inn * (Y - outt));
      if (!(g > 0.85 && g <= 1.0000001)) g = s.g?.[z ? 0 : 1] ?? s.g?.[z ? 1 : 0] ?? (e.fee !== undefined ? 1 - e.fee / 1e6 : this.pools.get(e.p)?.fee !== undefined ? 1 - this.pools.get(e.p).fee / 1e6 : null);
      if (g === null || g === undefined) return null; hops.push({ p: e.p, z, g: Math.min(1, g), from: z ? l[0] : l[1], to: z ? l[1] : l[0] }); }
    // asez pasii in cerc
    const path = [hops[0]], rest = hops.slice(1); while (rest.length) { const k = rest.findIndex((h) => h.from === path.at(-1).to); if (k < 0) return null; path.push(...rest.splice(k, 1)); } if (path.at(-1).to !== path[0].from) return null;
    const best = (get) => { let A = 1, B = 1, C = 0; for (const h of path) { const c = get(h.p); if (!c || !(c.x > 0) || !(c.y > 0)) return null; const X = h.z ? c.x : c.y, Y = h.z ? c.y : c.x, a = h.g * Y, bb = X, cc = h.g; C = bb * C + cc * A; A *= a; B *= bb; const m = Math.max(A, B, C); A /= m; B /= m; C /= m; } return A > B ? (Math.sqrt(A) - Math.sqrt(B)) ** 2 / C : 0; };
    const now = new Map(path.map((h) => [h.p, this.st.get(h.p).cur])), pi = best((p) => now.get(p)); if (!(pi > 0)) return { pi: pi ?? null, t: path[0].from, n: path.length };
    // merg inapoi in timp: starea dinaintea fiecarei schimbari
    const evs = []; for (const h of path) { const s = this.st.get(h.p); for (let k = 0; k < s.h.length; k++) evs.push([s.h[k].b, s.h[k].i, h.p, k > 0 ? s.h[k - 1].c : null]); } evs.sort((a, c) => c[0] - a[0] || c[1] - a[1]);
    const r = { pi, t: path[0].from, n: path.length }, cur = new Map(now); let k = 0; const lim = [["o", 0], ["h", 0.5]];
    while (k < evs.length && (r.o === undefined || r.h === undefined)) { const [eb, ei] = evs[k]; let unknown = false; while (k < evs.length && evs[k][0] === eb && evs[k][1] === ei) { if (!evs[k][3]) unknown = true; cur.set(evs[k][2], evs[k][3]); k++; } const v = unknown ? null : best((p) => cur.get(p)); for (const [n, f] of lim) if (r[n] === undefined) { if (v === null) { r[n] = eb; r[n + "x"] = 1; } else if (v <= pi * f) { r[n] = eb; r[n + "i"] = ei; } } }
    return r; // o: blocul in care castigul a devenit pozitiv; h: blocul in care a trecut de jumatate din valoarea finala; x: nu se vede inceputul
  }
}
/** Grupeaza loguri brute pe tranzactii, in ordinea lantului. */
export function group(logs) {
  const m = new Map(); for (const l of logs) { const e = decode(l); if (!e) continue; const b = Number(l.blockNumber), i = Number(l.transactionIndex), n = Number(l.logIndex); let g = m.get(l.transactionHash); if (!g) m.set(l.transactionHash, (g = { b, i, h: l.transactionHash, li: n, ev: [] })); e.n = n; g.ev.push(e); if (n < g.li) g.li = n; }
  const out = [...m.values()]; for (const g of out) g.ev.sort((x, y) => x.n - y.n); return out.sort((x, y) => x.b - y.b || x.i - y.i);
}

// ---------- chitanta: banii care ajung cu adevarat la bot, imprumuturile, banii proprii ----------
const id = ethers.id, TR = id("Transfer(address,address,uint256)"), WD = id("Deposit(address,uint256)"), WW = id("Withdrawal(address,uint256)");
const LOANS = { [id("FlashLoan(address,address,address,uint256,uint8,uint256,uint16)")]: (l) => [T(l.topics[2]), U(l.data, 1), U(l.data, 3)], [id("FlashLoan(address,address,address,uint256,uint256,uint16)")]: (l) => [T(l.topics[3]), U(l.data, 0), U(l.data, 1)], [id("FlashLoan(address,address,uint256,uint256)")]: (l) => [T(l.topics[2]), U(l.data, 0), U(l.data, 1)], [id("FlashLoan(address,address,uint256)")]: (l) => [T(l.topics[2]), U(l.data, 0), 0], [id("Flash(address,address,uint256,uint256,uint256,uint256)")]: (l) => [null, U(l.data, 0), U(l.data, 2), U(l.data, 1), U(l.data, 3)], [id("DODOFlashLoan(address,address,uint256,uint256)")]: (l) => [null, U(l.data, 2), 0, U(l.data, 3), 0] };
const LIQ = new Set([id("LiquidationCall(address,address,address,uint256,uint256,address,bool)"), id("LiquidationCall(address,address,address,uint256,uint256,address,uint256)"), id("Liquidate(bytes32,address,address,uint256,uint256,uint256,uint256,uint256)"), id("AbsorbCollateral(address,address,address,uint256,uint256)"), id("BuyCollateral(address,address,uint256,uint256)")]);
export function money(r, poolAddrs, senders) {
  const from = r.from.toLowerCase(), to = (r.to ?? ZERO).toLowerCase(), me = new Set([from, to, ...senders.filter((s) => s && !poolAddrs.has(s))]); poolAddrs = new Set([...poolAddrs].filter((p) => !me.has(p)));
  const bal = new Map(), net = new Map(), min = new Map(), loans = []; let liq = false; const ext = new Map(); // ext: token|adresa -> [dat la bot, primit de la bot]
  const add = (a, t, v) => { let m = net.get(a); if (!m) net.set(a, (m = new Map())); m.set(t, (m.get(t) ?? 0) + v); };
  for (const l of r.logs) {
    const k = l.topics[0], a = l.address.toLowerCase();
    if (k === TR && l.topics.length === 3 && l.data.length >= 66) { const f = T(l.topics[1]), t = T(l.topics[2]), v = U(l.data, 0), tk = norm(a); add(f, tk, -v); add(t, tk, v);
      const mf = me.has(f), mt = me.has(t); if (mf !== mt) { const n = (bal.get(tk) ?? 0) + (mt ? v : -v); bal.set(tk, n); if (n < (min.get(tk) ?? 0)) min.set(tk, n); const o = mt ? f : t, key = tk + "|" + o; let x = ext.get(key); if (!x) ext.set(key, (x = [0, 0])); x[mt ? 0 : 1] += v; } }
    else if (a === WETH && (k === WD || k === WW) && me.has(T(l.topics[1]))) { /* ETH <-> WETH in contul botului: aceeasi valoare, nu se numara */ const n = (bal.get(WETH) ?? 0); bal.set(WETH, n); }
    else if (LOANS[k]) loans.push([a, ...LOANS[k](l)]);
    else if (LIQ.has(k)) liq = true;
  }
  const mine = [...bal].filter(([, v]) => v !== 0), need = [...min].filter(([, v]) => v < 0).map(([t, v]) => [t, -v]);
  const third = []; for (const [a, m] of net) if (!me.has(a) && !poolAddrs.has(a) && a !== ZERO) for (const [t, v] of m) if (Math.abs(v) > 0) third.push([a, t, v]);
  const lend = []; for (const [key, [give, back]] of ext) { const [t, o] = key.split("|"); if (!poolAddrs.has(o) && o !== ZERO && give > 0 && back >= give * 0.99999 && back <= give * 1.02) lend.push([o, t, give, back - give]); }
  return { f: from, t: to, me: [...me], mine, need, loans, lend, third, liq };
}
