"use client";
import { type FormEvent, useEffect, useState } from "react";
import { Button, Empty, Note, Panel, State } from "@/components/ui";
import { useData } from "@/lib/data";
import { DEX, MODE, num, span } from "@/lib/format";

const FIELDS: { key: string; label: string; unit: string; scale?: number; step?: string }[] = [
  { key: "minNetProfitUsd", label: "Profit net minim", unit: "$" }, { key: "maxLoanUsd", label: "Împrumut maxim", unit: "$" }, { key: "maxSlippageBps", label: "Slippage maxim", unit: "%", scale: 100 }, { key: "maxPriceImpactBps", label: "Impact maxim asupra prețului", unit: "%", scale: 100 },
  { key: "minPoolLiquidityUsd", label: "Lichiditate minimă a fondului", unit: "$" }, { key: "maxDailyGasUsd", label: "Buget de gas pe zi", unit: "$" }, { key: "maxDailyExposureUsd", label: "Expunere maximă pe zi", unit: "$" }, { key: "maxGasPriceGwei", label: "Preț maxim al gasului", unit: "gwei" },
  { key: "maxFailedTransactions", label: "Eșecuri la rând până la oprire", unit: "" }, { key: "maxPendingTransactions", label: "Tranzacții simultane", unit: "" }, { key: "maxOracleDeviationBps", label: "Abatere maximă față de Chainlink", unit: "%", scale: 100 }, { key: "opportunityTtlMs", label: "O oportunitate expiră după", unit: "ms" },
  { key: "txDeadlineSeconds", label: "Termenul tranzacției", unit: "s" }, { key: "maxRiskScore", label: "Scor de risc maxim", unit: "" }, { key: "minExecutionProbability", label: "Șansa minimă de execuție", unit: "%", scale: 0.01 }, { key: "highProfitUsd", label: "Alertă de profit mare de la", unit: "$" },
];
export default function Settings() {
  const d = useData(), { settings: s, checklist: c, overview: o } = d, [token, setToken] = useState(""), [draft, setDraft] = useState<Record<string, string>>({}), [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null), [phrase, setPhrase] = useState("");
  useEffect(() => { if (s) setDraft(Object.fromEntries(FIELDS.map((f) => [f.key, String(+(s.settings[f.key] / (f.scale ?? 1)).toPrecision(12))]))); }, [s]);
  if (!s) return <Empty title="Se încarcă setările">Setările vin direct din motor.</Empty>;
  const say = (r: { ok: boolean; data: any }, good: string) => setMessage({ ok: r.ok, text: r.ok ? good : r.data.issues ? r.data.issues.map((i: any) => `${FIELDS.find((f) => f.key === i.field)?.label ?? i.field}: valoare în afara limitelor`).join(". ") : r.data.error ?? "Nu a mers" });
  const save = async (e: FormEvent) => { e.preventDefault(); const patch = Object.fromEntries(FIELDS.map((f) => [f.key, Number(draft[f.key].replace(",", ".")) * (f.scale ?? 1)])); if (Object.values(patch).some((v) => !Number.isFinite(v))) return setMessage({ ok: false, text: "Completează toate câmpurile cu numere." }); say(await d.act("PUT", "/api/settings", patch), "Setările au fost salvate."); };
  const missing = c?.items.filter((i) => !i.ok).length ?? 0;
  return (
    <div className="grid gap-5">
      <h1>Setări</h1>
      {d.source === "snapshot" ? <Panel><h2>Doar citire</h2><div className="mt-1.5"><Note>Pagina aceasta arată ultima rulare salvată. Setările se schimbă din dashboardul legat direct la motor, pe serverul tău.</Note></div></Panel> : !s.adminEnabled ? <Panel><h2>Doar citire</h2><div className="mt-1.5"><Note>Administrarea este dezactivată. Pune ADMIN_TOKEN în configurarea serverului și repornește motorul.</Note></div></Panel> : (
        <Panel><h2>{d.admin ? "Ești administrator" : "Intră ca administrator"}</h2><form className="mt-3 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); d.setToken(token); setToken(""); setMessage(null); }}>
          {d.admin ? <Button onClick={() => d.setToken("")}>Ieși</Button> : <><label className="grid gap-1 text-[14px] text-soft">Tokenul de administrator<input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} className="min-h-11 w-72 max-w-full rounded-md border border-line bg-ground px-3 text-ink" /></label><Button type="submit" tone="main" disabled={!token}>Intră</Button></>}
        </form><p className="mt-2 text-[13px] text-dim">Tokenul rămâne numai în memoria acestei pagini. Cheia portofelului nu se introduce niciodată aici.</p></Panel>)}
      {message && <p role="alert" className={`rounded-lg px-4 py-3 ${message.ok ? "bg-gain/15" : "bg-loss/15"}`}>{message.text}</p>}

      <Panel><h2>Limite de risc</h2><form onSubmit={save} className="mt-3"><div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">{FIELDS.map((f) => (
        <label key={f.key} className="grid gap-1 text-[14px] text-soft">{f.label}{f.unit && `, ${f.unit}`}<input inputMode="decimal" value={draft[f.key] ?? ""} readOnly={!d.admin} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} className={`num min-h-11 rounded-md border border-line px-3 text-ink ${d.admin ? "bg-ground" : "bg-raised/50"}`} /></label>))}</div>{d.admin && <div className="mt-5"><Button type="submit" tone="main">Salvează limitele</Button></div>}</form>
        <p className="mt-3 text-[13px] text-dim">Peste aceste limite, contractul are propriile maxime, care nu se pot schimba de aici.</p></Panel>

      <Panel><h2>Ce are voie să folosească</h2><dl className="mt-3 grid gap-4 text-[14px]"><div><dt className="text-dim">Tokenuri aprobate</dt><dd className="mt-0.5">{(s.settings.tokenWhitelist as string[]).join(", ")}</dd></div><div><dt className="text-dim">DEX-uri aprobate</dt><dd className="mt-0.5">{(s.settings.dexWhitelist as string[]).map((x) => DEX[x] ?? x).join(", ")}</dd></div><div><dt className="text-dim">Contractul nostru</dt><dd className="num mt-0.5 break-all">{s.contract ?? "nepublicat"}</dd></div></dl></Panel>

      <Panel><h2>Servere RPC</h2><ul className="mt-2">{o?.rpc.map((r) => <li key={r.host} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2 text-[14px]"><span className="break-all">{r.host}</span><span className="flex items-center gap-4"><span className="num text-dim">{span(r.latencyMs)}, {num(r.requests)} cereri</span><State value={r.ok ? "ONLINE" : "OFFLINE"} /></span></li>)}</ul></Panel>

      <Panel><h2>Notificări</h2><p className="mt-2 text-[14px]">Telegram: <State value={s.telegram.configured ? (s.telegram.lastError ? "EROARE" : "CONFIGURAT") : "NECONFIGURAT"} /></p>{!s.telegram.configured && <div className="mt-2"><Note>Pune TELEGRAM_BOT_TOKEN și TELEGRAM_CHAT_ID în configurarea serverului ca să primești alertele pe telefon.</Note></div>}{s.telegram.lastError && <p className="mt-2 text-[14px] text-loss-ink">{s.telegram.lastError}</p>}</Panel>

      <Panel>
        <h2>Pornirea modului live</h2>
        <div className="mt-1.5"><Note>Mod curent: {MODE[s.mode]?.toLowerCase()}. Live folosește bani reali. Se poate porni numai când toate verificările trec, iar fiecare este făcută de motor, nu declarată.</Note></div>
        {c && <><p className="mt-3 text-[14px]">{missing ? `${c.items.length - missing} din ${c.items.length} verificări trec.` : "Toate verificările trec."}</p><ul className="mt-2">{c.items.map((i) => <li key={i.id} className="grid gap-x-4 border-t border-line py-2 text-[14px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"><span>{i.ok ? <span className="text-gain">✓</span> : <span className="text-loss-ink">✕</span>} {i.label}</span><span className="break-words pl-5 text-dim sm:pl-0">{i.detail}</span></li>)}</ul></>}
        {d.admin && c && (s.mode === "LIVE" ? <div className="mt-4"><Button tone="danger" onClick={async () => say(await d.act("POST", "/api/live/deactivate"), "Modul live a fost oprit.")}>Oprește modul live</Button></div> : <div className="mt-4 grid gap-3"><div><Button onClick={async () => { const r = await d.act("POST", "/api/live/simulate"); setMessage({ ok: r.ok && r.data.ok, text: r.data.detail ?? r.data.error }); }}>Fă simularea finală</Button></div><label className="grid gap-1 text-[14px] text-soft">Ca să confirmi, scrie: {c.phrase}<input value={phrase} onChange={(e) => setPhrase(e.target.value)} className="min-h-11 max-w-md rounded-md border border-line bg-ground px-3 text-ink" /></label><div><Button tone="danger" disabled={phrase !== c.phrase || missing > 1} onClick={async () => { const r = await d.act("POST", "/api/live/activate", { phrase }); setPhrase(""); setMessage({ ok: r.data.mode === "LIVE", text: r.data.mode === "LIVE" ? "Modul live este pornit." : `Refuzat. Lipsesc: ${(r.data.items ?? []).filter((x: any) => !x.ok).map((x: any) => x.label).join("; ")}` }); }}>Pornește modul live</Button></div></div>)}
      </Panel>
    </div>
  );
}
