"use client";
import { type FormEvent, type ReactNode, useEffect, useMemo, useState } from "react";
import { Button, Empty, Note, Panel, State } from "@/components/ui";
import { useData } from "@/lib/data";
import { DEX, EVENT, MODE, num, span } from "@/lib/format";

interface Field { key: string; label: string; unit: string; scale?: number }
const ALL: Field[] = [
  { key: "minNetProfitUsd", label: "Profit net minim", unit: "$" }, { key: "maxLoanUsd", label: "Împrumut maxim", unit: "$" }, { key: "maxSlippageBps", label: "Slippage maxim", unit: "%", scale: 100 }, { key: "maxPriceImpactBps", label: "Impact maxim asupra prețului", unit: "%", scale: 100 },
  { key: "minPoolLiquidityUsd", label: "Lichiditate minimă a fondului", unit: "$" }, { key: "maxDailyGasUsd", label: "Buget de gas pe zi", unit: "$" }, { key: "maxDailyExposureUsd", label: "Expunere maximă pe zi", unit: "$" }, { key: "maxGasPriceGwei", label: "Preț maxim al gasului", unit: "gwei" },
  { key: "priorityFeeShareBps", label: "Cât din câștig oferi pentru ordine", unit: "%", scale: 100 }, { key: "maxPriorityFeeUsd", label: "Oferta maximă pentru o tranzacție", unit: "$" },
  { key: "maxFailedTransactions", label: "Eșecuri la rând până la oprire", unit: "" }, { key: "maxPendingTransactions", label: "Tranzacții simultane", unit: "" }, { key: "maxOracleDeviationBps", label: "Abatere maximă față de Chainlink", unit: "%", scale: 100 }, { key: "opportunityTtlMs", label: "O oportunitate expiră după", unit: "ms" },
  { key: "txDeadlineSeconds", label: "Termenul tranzacției", unit: "s" }, { key: "maxRiskScore", label: "Scor de risc maxim", unit: "din 100" }, { key: "minExecutionProbability", label: "Șansa minimă de execuție", unit: "%", scale: 0.01 }, { key: "highProfitUsd", label: "Alertă de profit mare de la", unit: "$" },
];
const shown = (settings: Record<string, any>, f: Field) => String(+(settings[f.key] / (f.scale ?? 1)).toPrecision(12)).replace(".", ","), parse = (v: string) => Number(v.trim().replace(/\s/g, "").replace(",", "."));
type Message = { ok: boolean; text: string } | null;

export default function Settings() {
  const d = useData(), { settings: s, overview: o } = d, [token, setToken] = useState(""), [draft, setDraft] = useState<Record<string, string>>({}), [message, setMessage] = useState<Message>(null), saved = useMemo(() => (s ? JSON.stringify(s.settings) : ""), [s]);
  const FIELDS = useMemo(() => ALL.filter((f) => s && f.key in s.settings), [s]); // o rulare salvata mai veche poate sa nu aiba setarile noi
  useEffect(() => { if (saved) { const v = JSON.parse(saved); setDraft(Object.fromEntries(FIELDS.map((f) => [f.key, shown(v, f)]))); } }, [saved, FIELDS]);
  if (!s) return <Empty title="Se încarcă setările">Setările vin direct din motor.</Empty>;
  const say = (r: { ok: boolean; data: any }, good: string) => setMessage({ ok: r.ok, text: r.ok ? good : r.data.issues ? r.data.issues.map((i: any) => `${FIELDS.find((f) => f.key === i.field)?.label ?? i.field}: valoarea este în afara limitelor permise`).join(". ") : r.data.error ?? "Nu a mers" });
  const put = async (patch: Record<string, unknown>, good: string) => say(await d.act("PUT", "/api/settings", patch), good);
  const save = async (e: FormEvent) => {
    e.preventDefault(); const wrong = FIELDS.filter((f) => !Number.isFinite(parse(draft[f.key])) || !draft[f.key].trim()); if (wrong.length) return setMessage({ ok: false, text: `Scrie un număr la: ${wrong.map((f) => f.label.toLowerCase()).join(", ")}` });
    await put(Object.fromEntries(FIELDS.map((f) => [f.key, +(parse(draft[f.key]) * (f.scale ?? 1)).toPrecision(12)])), "Limitele au fost salvate.");
  };
  const toggle = (key: string, value: string, label: string) => { const list = s.settings[key] as string[], on = list.includes(value); void put({ [key]: on ? list.filter((x) => x !== value) : [...list, value] }, `${label}: ${on ? "scos" : "adăugat"}.`); };
  const tokens = [...new Set([...(o?.prices.map((p) => p.symbol) ?? []), ...(s.settings.tokenWhitelist as string[])])], signIn = async (e: FormEvent) => { e.preventDefault(); d.setToken(token); setToken(""); setMessage(null); };
  return (
    <div className="grid gap-5">
      <h1>Setări</h1>
      {d.source === "snapshot" ? <Panel><h2>Doar citire</h2><div className="mt-1.5"><Note>Pagina aceasta arată ultima rulare salvată. Setările se schimbă din dashboardul legat direct la motor, pe serverul tău.</Note></div></Panel>
        : !s.adminEnabled ? <Panel><h2>Doar citire</h2><div className="mt-1.5"><Note>Administrarea este dezactivată. Pune ADMIN_TOKEN în configurarea serverului și repornește motorul.</Note></div></Panel>
        : d.admin ? <Panel><div className="flex flex-wrap items-center justify-between gap-3"><div><h2>Administrator</h2><p className="mt-0.5 text-[13px] text-dim">Tokenul rămâne numai în memoria acestei pagini.</p></div><Button onClick={() => { d.setToken(""); setMessage(null); }}>Ieși</Button></div></Panel>
        : <Panel><h2>Intră ca administrator</h2><form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={signIn}><label className="grid gap-1 text-[14px] text-soft">Tokenul de administrator<input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} className="min-h-11 w-72 max-w-full rounded-md border border-line bg-ground px-3 text-ink" /></label><Button type="submit" tone="main" disabled={!token}>Intră</Button></form><p className="mt-2 text-[13px] text-dim">Este tokenul pus de tine pe server (ADMIN_TOKEN). Cheia portofelului nu se introduce niciodată aici.</p></Panel>}
      {message && <p role="alert" className={`rounded-lg px-4 py-3 ${message.ok ? "bg-gain/15" : "bg-loss/15"}`}>{message.text}</p>}

      <Panel><h2>Limite de risc</h2>
        {d.admin ? <form onSubmit={save} className="mt-3"><div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">{FIELDS.map((f) => <label key={f.key} className="grid gap-1 text-[14px] text-soft"><span>{f.label}{f.unit && <span className="text-dim"> ({f.unit})</span>}</span><input inputMode="decimal" value={draft[f.key] ?? ""} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} className="num min-h-11 rounded-md border border-line bg-ground px-3 text-ink" /></label>)}</div><div className="mt-5"><Button type="submit" tone="main">Salvează limitele</Button></div></form>
          : <dl className="mt-2 grid gap-x-8 text-[14px] sm:grid-cols-2">{FIELDS.map((f) => <div key={f.key} className="flex justify-between gap-4 border-t border-line py-2"><dt className="text-soft">{f.label}</dt><dd className="num whitespace-nowrap">{num(s.settings[f.key] / (f.scale ?? 1), 4)}{f.unit === "%" ? "%" : f.unit && ` ${f.unit}`}</dd></div>)}</dl>}
        <p className="mt-3 text-[13px] text-dim">Motorul are maxime fixe peste aceste limite, iar contractul le are pe ale lui. Niciunele nu se pot schimba de aici.</p></Panel>

      <Panel><h2>Ce are voie să folosească</h2>
        <Choices title="Tokenuri" list={tokens} chosen={s.settings.tokenWhitelist} name={(x) => x} admin={d.admin} toggle={(x) => toggle("tokenWhitelist", x, x)} />
        <Choices title="DEX-uri" list={Object.keys(DEX)} chosen={s.settings.dexWhitelist} name={(x) => DEX[x]} admin={d.admin} toggle={(x) => toggle("dexWhitelist", x, DEX[x])} />
        <dl className="mt-4 text-[14px]"><dt className="text-dim">Contractul nostru</dt><dd className="num mt-0.5 !whitespace-normal break-all">{s.contract ?? "nepublicat"}</dd></dl></Panel>

      <Panel><h2>Servere RPC</h2><ul className="mt-2">{o?.rpc.map((r) => <li key={r.host} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2 text-[14px]"><span className="break-all">{r.host}</span><span className="flex items-center gap-4"><span className="text-dim">{r.requests ? <><span className="num">{num(r.requests)}</span> cereri{r.latencyMs !== null && <>, <span className="num">{span(r.latencyMs)}</span></>}</> : "de rezervă"}</span><State value={r.ok ? "ONLINE" : "OFFLINE"} /></span></li>)}</ul>
        <p className="mt-2 text-[13px] text-dim">{o?.headStream ? `Blocurile noi vin prin WebSocket: ${o.headStream.connected ? "conectat" : "se reconectează"}. ` : ""}Lista se schimbă din RPC_URLS, pe server.</p></Panel>

      <Panel><h2>Notificări</h2><p className="mt-2 flex items-center gap-3 text-[14px]">Telegram <State value={s.telegram.configured ? (s.telegram.lastError ? "EROARE" : "CONFIGURAT") : "NECONFIGURAT"} /></p>
        {!s.telegram.configured && <div className="mt-2"><Note>Pune TELEGRAM_BOT_TOKEN și TELEGRAM_CHAT_ID în configurarea serverului ca să primești alertele pe telefon. În dashboard apar oricum toate, pe pagina Acum.</Note></div>}{s.telegram.lastError && <p className="mt-2 text-[14px] text-loss-ink">{s.telegram.lastError}</p>}
        <Choices title="Ce se trimite pe Telegram" list={Object.keys(EVENT)} chosen={s.settings.notifyTelegram ? s.settings.notifyEvents : []} name={(x) => EVENT[x]} admin={d.admin && s.settings.notifyTelegram} toggle={(x) => toggle("notifyEvents", x, EVENT[x])} />
        {d.admin && <div className="mt-4"><Button onClick={() => void put({ notifyTelegram: !s.settings.notifyTelegram }, s.settings.notifyTelegram ? "Notificările Telegram sunt oprite." : "Notificările Telegram sunt pornite.")}>{s.settings.notifyTelegram ? "Oprește notificările Telegram" : "Pornește notificările Telegram"}</Button></div>}</Panel>

      <Live say={say} setMessage={setMessage} />
    </div>
  );
}

function Choices({ title, list, chosen, name, admin, toggle }: { title: string; list: string[]; chosen: string[]; name: (x: string) => string; admin: boolean; toggle: (x: string) => void }) {
  const visible = admin ? list : list.filter((x) => chosen.includes(x));
  return <div className="mt-4 text-[14px]"><p className="text-dim">{title}</p>{admin ? <div className="mt-2 flex flex-wrap gap-2">{visible.map((x) => { const on = chosen.includes(x); return <button key={x} type="button" aria-pressed={on} onClick={() => toggle(x)} className={`min-h-11 rounded-md border px-3 ${on ? "border-cyan text-ink" : "border-line text-dim line-through"}`}>{name(x)}</button>; })}</div> : <p className="mt-0.5">{visible.length ? visible.map(name).join(", ") : "nimic"}</p>}</div>;
}

function Live({ say, setMessage }: { say: (r: { ok: boolean; data: any }, good: string) => void; setMessage: (m: Message) => void }) {
  const d = useData(), { checklist: c, settings: s, overview: o } = d, [phrase, setPhrase] = useState(""), [starting, setStarting] = useState(false); if (!s) return null;
  const missing = c?.items.filter((i) => !i.ok) ?? [], only = missing.length === 1 && missing[0].id === "simulation", ready = !missing.length || only;
  const block = (title: string, children: ReactNode) => <div className="mt-5 border-t border-line pt-4"><h3 className="font-semibold">{title}</h3>{children}</div>;
  return (
    <Panel>
      <h2>Modul live</h2>
      <div className="mt-1.5"><Note>Mod curent: {MODE[s.mode]?.toLowerCase()}. Live folosește bani reali. Se poate porni numai când toate verificările de mai jos trec, iar fiecare este făcută de motor, nu declarată.</Note></div>
      {c && <><p className="mt-4 text-[14px] font-medium">{missing.length ? `Trec ${c.items.length - missing.length} din ${c.items.length} verificări.` : "Toate verificările trec."}</p><ul className="mt-2">{c.items.map((i) => <li key={i.id} className="grid grid-cols-1 gap-x-6 border-t border-line py-2 text-[14px] sm:grid-cols-2"><span className="min-w-0"><span aria-hidden className={i.ok ? "text-gain" : "text-loss-ink"}>{i.ok ? "✓" : "✕"}</span><span className="sr-only">{i.ok ? "trece" : "nu trece"}</span> {i.label}</span><span className="min-w-0 pl-5 text-dim [overflow-wrap:anywhere] sm:pl-0">{i.detail}</span></li>)}</ul></>}
      {d.admin && c && s.mode === "LIVE" && block("Oprește modul live", <div className="mt-3"><Button tone="danger" onClick={async () => say(await d.act("POST", "/api/live/deactivate"), "Modul live a fost oprit. Botul continuă în simulare.")}>Oprește modul live</Button></div>)}
      {d.admin && c && s.mode !== "LIVE" && block("Pornește modul live", <>
        <div className="mt-3"><Button onClick={async () => { const r = await d.act("POST", "/api/live/simulate"); setMessage({ ok: r.ok && r.data.ok, text: `Simularea finală: ${r.data.detail ?? r.data.error}.` }); }}>Fă simularea finală</Button></div>
        <label className="mt-4 grid gap-1 text-[14px] text-soft">Ca să confirmi, scrie exact: {c.phrase}<input value={phrase} autoCapitalize="characters" autoComplete="off" onChange={(e) => setPhrase(e.target.value)} className="min-h-11 max-w-md rounded-md border border-line bg-ground px-3 text-ink" /></label>
        <div className="mt-3"><Button tone="danger" disabled={phrase !== c.phrase || !ready || starting} onClick={async () => { setStarting(true); const r = await d.act("POST", "/api/live/activate", { phrase }).finally(() => setStarting(false)), bad = (r.data.items ?? []).filter((x: any) => !x.ok).map((x: any) => x.label); setPhrase(""); setMessage(r.data.mode === "LIVE" ? { ok: true, text: "Modul live este pornit." } : { ok: false, text: bad.length ? `Refuzat. Nu trec: ${bad.join("; ")}` : r.data.error ?? "Refuzat." }); }}>{starting ? "Se verifică" : "Pornește modul live"}</Button></div>
        {!ready && <p className="mt-2 text-[13px] text-dim">Butonul se activează când toate verificările trec.</p>}</>)}
      {d.admin && o && block("Oprire de urgență", <><p className="mt-1 text-[14px] text-soft">{o.breaker.emergencyStop || o.breaker.open ? `Execuția este oprită: ${o.breaker.reason ?? "oprire de urgență"}. Nu repornește singură.` : "Oprește imediat orice execuție. Rămâne așa până o repornești tu."}</p><div className="mt-3">{o.breaker.emergencyStop || o.breaker.open ? <Button tone="main" onClick={async () => say(await d.act("POST", "/api/resume"), "Execuția poate continua.")}>Repornește execuția</Button> : <Button tone="danger" onClick={async () => say(await d.act("POST", "/api/emergency-stop"), "Execuția este oprită.")}>Oprire de urgență</Button>}</div></>)}
    </Panel>
  );
}
