// Incarca datele tiparite si calculeaza pentru fiecare arbitraj: brut, gaz, bacsis, net, vechime, acoperire.
import { undump } from "./undump.mjs"; import { existsSync, writeFileSync, readFileSync } from "node:fs";
export function load(file) {
  const get = (n, d) => { try { return undump(file, n); } catch (e) { if (d !== undefined) { console.log("lipsa", n, e.message.slice(0, 80)); return d; } throw e; } };
  const days = get("zile"), rows = get("arbi"), pools = get("fonduri"), toks = get("tokenuri"), addrs = get("adrese2"), att = get("incercari", null), comp = get("concurenta", []), nonce = get("nonce", []), contracts = get("contracte", []), raw = get("brute", []);
  const low = (x) => x.toLowerCase(), T = Object.fromEntries(toks.map((t, i) => [low(t[0]), i]));
  const A = { WETH: "0x82af49447d8a07e3bd95bd0d56f35241523fbab1", USDC: "0xaf88d065e77c8cc2239327c5edb3a432268e5831", USDCe: "0xff970a61a04b1ca14834a43f5de4533ebddb5cc8", USDT: "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9", WBTC: "0x2f2a2543b76a4166549f7aab2e75bef0aefc5b0f", ARB: "0x912ce59144191c1204e64559fe8253a0e49e6548", LINK: "0xf97f4df75117a78c1a5a0dbb814af92458539fb4", DAI: "0xda10009cbd5d07dd0cecc66161fc93d7c9000da1" };
  const eight = new Set(Object.values(A).map((a) => T[a])), stab = new Set([A.USDC, A.USDCe, A.USDT, A.DAI].map((a) => T[a])), weth = T[A.WETH], major = new Set([...eight]);
  const FAC = { "0x1f98431c8ad98523631ae4a59f267346ea31f984": "Uniswap V3", "0xf1d7cc64fb4452f05c498126312ebe29f30fbcf9": "Uniswap V2", "0xc35dadb65012ec5796536bd9864ed8773abc74c4": "SushiSwap V2", "0x1af415a1eba07a4986a52b6f2e7de7003d82231e": "SushiSwap V3", "0x0bfbcf9fa4f9c56b0f40a671ad40e0805a091865": "PancakeSwap V3", "0x02a84c1b3bbd7401a5f7fa98a384ebc70bb5749e": "PancakeSwap V2", "0x6eccab422d763ac031210895c81787e87b43a652": "Camelot V2", "0x1a3c9b1d2f0529d97f2afc5136cc23e58f1fd35b": "Camelot V3", "0xbefc4b405041c5833f53412ff997ed2f697a2f37": "Camelot V4", "0xaa2cd7477c451e703f3b9ba5663334914763edf8": "Ramses CL", "0xd0019e86edb35e1fedaab03aed5c3c60f115d28b": "Ramses CL v3", "0xaaa20d08e59f6561f242b08513d36266c5a29415": "Ramses V1", "0x88a60ee77392577c355c0acb2a8d476d5a4ec03a": "Aero CL" };
  const KN = { v4: "Uniswap V4", curve: "Curve", curve2: "Curve", curve3: "Curve", fluid: "Fluid", metric: "Metric (oracle)", woo: "WOOFi (oracle)", dodo: "DODO", bal2: "Balancer V2", bal3: "Balancer V3", lb: "LFJ", lb20: "LFJ", mav: "Maverick V2" };
  const kd = new Map(); for (const r of rows) if (r[13] && r[13][3] !== undefined) kd.set(r[13][3], r[13][2]); const HAND = { "0x5520385bfcf07ec87c4c53a7d8d65595dff69fa4": "WOOFi (oracle)", "0x1666ea6e83bcc3473111732ef086ba47e6eddeb7": "DODO pool (maker)" };
  const dex = pools.map((p, i) => HAND[low(p[0])] ?? KN[p[1]] ?? KN[p[1] === "?" ? kd.get(i) : ""] ?? FAC[p[2]] ?? (p[2] ? `${p[1]} ${p[2].slice(0, 8)}` : p[1] + " ?")); const OUR = new Set(["Uniswap V3", "Camelot V2", "Camelot V3", "Camelot V4"]);
  // pretul: doua surse; daca difera cu peste 15% se ia cel mai mic; daca e una singura, se noteaza
  const price = (t, d) => { const x = toks[t][3][d], on = x[0], ll = x[3], w = x[2], n = x[1]; if (stab.has(t)) return [ll && Math.abs(ll - 1) < 0.03 ? ll : 1, 2]; if (on && ll) return Math.abs(on / ll - 1) < 0.15 ? [on, 2] : [Math.min(on, ll), 1]; if (ll) return [ll, 1]; if (on && w > 2000 && n >= 20) return [on, 0]; return [0, -1]; };
  const usd = (t, v, d, eth) => { const dec = toks[t][2]; if (dec === null || dec === undefined) return [0, -1]; if (t === weth) return [(v / 1e18) * eth, 2]; const [p, q] = price(t, d); return [(v / 10 ** dec) * p, q]; };
  const PMi = addrs.findIndex((a) => low(a) === "0x360e68faccca8ca495c1b759fd9eee466db9fb32"), SKIP = new Set(["0x52aa899454998be5b000ad077a46bbe360f4e497"].map((a) => addrs.findIndex((x) => low(x) === a)));
  const recv = new Map(); for (const r of rows) for (const [a, t, v] of r[21]) if (v > 0 && major.has(t) && r[11].some((n) => n[0] === t && v >= n[1] * 0.9 && v <= n[1] * 1.1)) { const k = r[7] + "|" + a; recv.set(k, (recv.get(k) ?? 0) + 1); }
  const arbs = rows.map((r) => {
    const [d, off, i, h, kind, eth, from, to, gas, eff, bf, nets, legs, last, all, prop, gap, mine, need, loans, lend, third, liq, gl1] = r; const net = new Map(nets), M = new Map(mine); let gross = 0, q = 2, claim = 0, taxed = 0;
    // castigul: nu mai mult decat au pierdut fondurile la fiecare token; ce a platit in plus se scade; WETH scos ca ETH si creantele V4 se numara; taxa unui token nu
    const got = new Map(), v4 = legs.some((l) => pools[l[0]][1] === "v4"); let gp = 0, unp = 0, unwrapped = 0;
    for (const [t, g] of net) { gp += usd(t, g, d, eth)[0]; if (g <= 0) { got.set(t, g); continue; } let v = Math.max(0, M.get(t) ?? 0); const th = third.filter((x) => x[1] === t && x[2] > 0 && !SKIP.has(x[0]));
      for (const [ad, , w] of th) if (recv.get(to + "|" + ad) >= 2 || (major.has(t) && w >= g * 0.5 && w <= g * 1.1)) v += w; else taxed++;
      if (v < g * 0.9 && t === weth && !th.some((x) => x[2] > g * 0.3)) { v = g; unwrapped++; } else if (v < g * 0.1 && v4 && major.has(t) && !th.length) { v = g; claim++; }
      got.set(t, Math.min(v, g)); }
    for (const [t, v] of M) if (!net.has(t) && v < 0) got.set(t, v);
    for (const [t, v] of got) { const [x, k] = usd(t, v, d, eth); gross += x; if (Math.abs(x) > 0.02 * Math.abs(gp) || k < 0) { q = Math.min(q, k); if (k < 0) unp++; } }
    const cnt = new Map(); for (const l of legs) { const o = cnt.get(l[0]) ?? [0, 0]; o[l[1] < l[2] ? 0 : 1]++; cnt.set(l[0], o); } const drain = [...cnt.values()].some((o) => o[0] && o[1] && o[0] + o[1] >= 3);
    const fee = loans.reduce((s, l) => s + (l[1] !== null && l[3] ? usd(l[1], l[3], d, eth)[0] : 0), 0) || lend.reduce((s, l) => s + usd(l[1], l[3], d, eth)[0], 0);
    const g = (gas * eff) / 1e18 * eth, tip = bf === null ? 0 : (gas * Math.max(0, eff - bf)) / 1e18 * eth; const vol = legs.map((l) => usd(l[1], l[3], d, eth)[0] || usd(l[2], l[4], d, eth)[0]).filter((x) => x > 0);
    // imprumutul necesar: cat din tokenul de pornire (cel castigat, daca intra intr-un fond) trebuie avut
    const st = nets.filter((n) => n[1] > 0).sort((a, b) => usd(b[0], b[1], d, eth)[0] - usd(a[0], a[1], d, eth)[0])[0]?.[0]; const inp = legs.filter((l) => l[1] === st).reduce((s, l) => s + usd(l[1], l[3], d, eth)[0], 0), size = inp || Math.min(...(vol.length ? vol : [0]));
    const needUsd = need.reduce((s, [t, v]) => s + usd(t, v, d, eth)[0], 0); const dx = [...new Set(legs.map((l) => dex[l[0]]))], tk = [...new Set(legs.flatMap((l) => [l[1], l[2]]))];
    return { d, b: days[d].from + off, off, i, h, kind, eth, from, to, gas, eff, bf, tipw: bf === null ? null : eff - bf, legs, last, all, prop, gap, need, loans, lend, liq, gross, gp, q, unp, claim, unwrapped, drain, taxed, fee, g, tip, net: gross - g, size, vol: vol.length ? Math.max(...vol) : 0, needUsd, dx, tk, our: dx.every((x) => OUR.has(x)) && tk.every((t) => eight.has(t)), ourDex: dx.every((x) => OUR.has(x)), ourTok: tk.every((t) => eight.has(t)), age: last ? last[0] : null, got: [...got] };
  });
  return { days, rows, pools, toks, addrs, att, comp, nonce, contracts, raw, arbs, dex, usd, price, eight, sym: (t) => toks[t][1], weth };
}
export const q = (l, p) => { if (!l.length) return NaN; const s = [...l].sort((a, b) => a - b), x = p * (s.length - 1), i = Math.floor(x); return s[i] + (x - i) * ((s[i + 1] ?? s[i]) - s[i]); };
export const sum = (l, f = (x) => x) => l.reduce((s, x) => s + f(x), 0), f2 = (x, n = 2) => (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : Number(x).toFixed(n)), pct = (x) => (100 * x).toFixed(1) + "%";
export const group = (l, f) => { const m = new Map(); for (const x of l) for (const k of [f(x)].flat()) { let o = m.get(k); if (!o) m.set(k, (o = [])); o.push(x); } return m; };
