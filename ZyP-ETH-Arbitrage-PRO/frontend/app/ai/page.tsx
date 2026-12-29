"use client";
import Link from "next/link";
import { useState } from "react";
import { NetBar } from "@/components/Ruler";
import { Empty, Fact, Note, Panel, Signed, State } from "@/components/ui";
import { useData } from "@/lib/data";
import { compact, count, DEX, gwei, num, pct, share, span, stamp, usd } from "@/lib/format";

const names = (d: string) => d.split("+").map((x) => DEX[x] ?? x).join(" și ");
export default function AI() {
  const { ai, overview: o, market, pools } = useData(), [all, setAll] = useState(false);
  if (!ai) return <Empty title="Se încarcă analizatorul">Analiza apare imediat ce motorul răspunde.</Empty>;
  const need = Math.min(1, ai.observations / ai.neededForModel), m = ai.metrics, top = market?.slice(0, 5) ?? [], scale = Math.max(...top.map((r) => Math.abs(r.netBps)), 0.01), listed = [...(pools ?? [])].sort((a, b) => b.liquidityUsd - a.liquidityUsd);
  return (
    <div className="grid gap-5">
      <div><h1>Analizatorul AI</h1><div className="mt-1.5"><Note>Un model statistic care învață numai din diferențele de preț observate de motor pe piața reală. Nu are acces la bani, la setări sau la contract. Când nu are destule date, spune că nu știe.</Note></div></div>
      <Panel>
        <h2><State value={ai.status} /></h2>
        <dl className="mt-3 grid grid-cols-2 gap-5 sm:grid-cols-4"><Fact label="Diferențe observate">{num(ai.observations)}</Fact><Fact label="Deschise acum">{num(ai.openGaps)}</Fact><Fact label="Timpul de execuție luat în calcul">{span(ai.horizonMs)}</Fact><Fact label="Oportunități analizate" hint="cele mai recente">{num(ai.latest.length)}</Fact></dl>
        {!ai.weights && <div className="mt-4"><p className="text-[14px] text-soft">{ai.observations < ai.neededForModel ? `Modelul se antrenează de la ${count(ai.neededForModel, "observație", "observații")}. Se numără numai diferențele care acoperă comisionul Aave și gasul; pe cele mai mici nu le vrea nimeni, deci nu spun nimic despre concurență.` : "Modelul nu bate încă media simplă, deci se folosesc frecvențele observate."}</p><div className="mt-2 h-2 rounded-full bg-raised" role="img" aria-label={`${ai.observations} din ${ai.neededForModel} observații`}><div className="h-2 rounded-full bg-[#00c2a8]" style={{ width: `${Math.max(need * 100, ai.observations ? 1 : 0)}%` }} /></div></div>}
      </Panel>

      {o && <Panel>
        <h2>Condițiile pieței</h2>
        <dl className="mt-3 grid grid-cols-2 gap-5 sm:grid-cols-4"><Fact label="Volatilitatea ETH" hint="media pe 10 minute">{ai.volatilityBpsPerMin === null ? "se măsoară" : `${pct(ai.volatilityBpsPerMin)} pe minut`}</Fact><Fact label="Prețul ETH" hint="Chainlink">{usd(o.prices.find((p) => p.symbol === "WETH")?.usd)}</Fact><Fact label="Prețul gasului">{gwei(o.gas.gwei)}</Fact><Fact label="Prețuri neobișnuite acum">{num(ai.anomalies.length)}</Fact></dl>
        {!!ai.anomalies.length && <ul className="mt-3 list-disc pl-5 text-[14px] text-soft">{ai.anomalies.map((a) => <li key={a.pool}>{a.text}</li>)}</ul>}
      </Panel>}

      {!!top.length && <Panel>
        <h2>Traseele, comparate</h2>
        <p className="mt-0.5 max-w-[68ch] text-[13px] text-dim">Cele mai apropiate de câștig, după toate costurile, ca procent din suma împrumutată.</p>
        <ul className="mt-3">{top.map((r) => <li key={r.routeId} className="grid items-center gap-x-5 gap-y-1 border-t border-line py-2.5 text-[14px] sm:grid-cols-[minmax(0,1fr)_120px_84px]"><span>{r.path}</span><span className="max-sm:hidden"><NetBar value={r.netBps} scale={scale} /></span><Signed value={r.netBps} text={pct(r.netBps, true)} className="sm:text-right" /></li>)}</ul>
        <Link href="/scanner" className="mt-1 inline-flex min-h-11 items-center text-[14px] text-cyan underline-offset-4 hover:underline">Vezi toate traseele comparate</Link>
      </Panel>}

      {!!listed.length && <Panel>
        <h2>Lichiditatea, fond cu fond</h2>
        <p className="mt-0.5 max-w-[68ch] text-[13px] text-dim">Cât de aproape este prețul fiecărui fond de cel Chainlink. O abatere mare într-un fond mic nu este o ocazie: nu are destui bani în el.</p>
        <div className="mt-3 overflow-x-auto"><table className="w-full text-[14px]"><thead><tr className="text-left text-[13px] text-dim [&>th]:py-2 [&>th]:pr-4 [&>th]:font-normal"><th scope="col">Fond</th><th scope="col" className="text-right">Lichiditate</th><th scope="col" className="text-right max-sm:hidden">Volum 24 h</th><th scope="col" className="!pr-0 text-right">Față de Chainlink</th></tr></thead>
          <tbody>{listed.slice(0, all ? undefined : 10).map((p) => <tr key={p.address} className="border-t border-line [&>td]:py-2 [&>td]:pr-4"><td><span className="font-medium">{p.pair}</span> <span className="text-dim">{p.label}</span></td><td className="num text-right">{compact(p.liquidityUsd)}</td><td className="num text-right max-sm:hidden">{compact(p.volumeUsd)}</td><td className="num !pr-0 text-right">{pct(p.deviationBps, true)}</td></tr>)}</tbody></table></div>
        {listed.length > 10 && <button type="button" onClick={() => setAll(!all)} className="mt-1 min-h-11 text-[14px] text-cyan underline-offset-4 hover:underline">{all ? "Arată numai primele 10" : `Arată toate cele ${count(listed.length, "fond", "fonduri")}`}</button>}
      </Panel>}

      <Panel>
        <h2>Cât rezistă diferențele de preț</h2>
        <p className="mt-0.5 max-w-[68ch] text-[13px] text-dim">Câte mai existau după {span(ai.horizonMs)}. Punctul este valoarea observată, linia arată între ce limite poate fi cea reală (95%).</p>
        {ai.byDex.length ? <ul className="mt-3">{ai.byDex.map((d) => (
          <li key={d.dexes} className="border-t border-line py-3"><div className="flex flex-wrap items-baseline justify-between gap-x-4"><span className="font-medium">{names(d.dexes)}</span><span className="num">{share(d.survivalRate)}</span></div>
            <div className="relative mt-2 h-4" role="img" aria-label={`${share(d.survivalRate)}, între ${share(d.interval[0])} și ${share(d.interval[1])}`}><div className="absolute inset-0 my-auto h-px bg-line" /><div className="absolute inset-y-0 my-auto h-1 rounded-full bg-[#00c2a8]/50" style={{ left: `${d.interval[0] * 100}%`, width: `${(d.interval[1] - d.interval[0]) * 100}%` }} /><div className="absolute inset-y-0 my-auto size-3 -translate-x-1/2 rounded-full bg-[#00c2a8] ring-2 ring-panel" style={{ left: `${d.survivalRate * 100}%` }} /></div>
            <p className="mt-1 text-[13px] text-dim">{count(d.samples, "observație", "observații")}, durata mediană {span(d.medianLifetimeMs)}, diferență mediană {pct(d.medianMarginBps)}</p></li>))}</ul> : <div className="mt-3"><Empty title="Nicio diferență încheiată încă">O diferență care acoperă comisionul Aave și gasul devine o observație când dispare. Apar rar și țin puțin.</Empty></div>}
      </Panel>

      <Panel>
        <h2>Cât de bun este modelul</h2>
        {m ? (<><dl className="mt-3 grid grid-cols-2 gap-5 sm:grid-cols-4"><Fact label="Eroare Brier" hint="mai mic este mai bine">{num(m.brier, 3)}</Fact><Fact label="Media simplă greșește">{num(m.baselineBrier, 3)}</Fact><Fact label="Ordonare corectă (AUC)" hint="0,5 este ghicit la întâmplare">{m.auc === null ? "necunoscut" : num(m.auc, 2)}</Fact><Fact label="Măsurat pe">{num(m.samples)} cazuri noi</Fact></dl>
          <div className="mt-4 overflow-x-auto"><table className="w-full max-w-[560px] text-[14px]"><caption className="pb-2 text-left text-soft">Ce a prezis și ce s-a întâmplat</caption><thead className="text-left text-dim"><tr><th className="py-1.5 font-normal">Șansa prezisă</th><th className="py-1.5 text-right font-normal">Media prezisă</th><th className="py-1.5 text-right font-normal">S-a întâmplat</th><th className="py-1.5 text-right font-normal">Cazuri</th></tr></thead><tbody>{m.calibration.map((c) => <tr key={c.from} className="border-t border-line"><td className="py-1.5">{share(c.from)} până la {share(c.to)}</td><td className="num py-1.5 text-right">{share(c.predicted)}</td><td className="num py-1.5 text-right">{share(c.observed)}</td><td className="num py-1.5 text-right">{num(c.n)}</td></tr>)}</tbody></table></div>
          {ai.weights && <><p className="mt-5 text-soft">Ce contează cel mai mult în predicție</p><ul className="mt-2 grid gap-1.5 text-[14px]">{[...ai.weights].sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).map((w) => <li key={w.name} className="flex justify-between gap-4 border-t border-line py-1.5"><span>{w.name}</span><span className="num">{num(w.weight, 2)}</span></li>)}</ul></>}</>) : <div className="mt-2"><Note>Performanța se măsoară pe date pe care modelul nu le-a văzut la antrenare. Până la {count(ai.neededForModel, "observație", "observații")} nu există ce măsura.</Note></div>}
      </Panel>

      <Panel>
        <h2>Ultimele analize</h2>
        {ai.latest.length ? <ul className="mt-2">{ai.latest.slice(0, 8).map((l) => (
          <li key={l.id} className="border-t border-line py-3 text-[14px]"><div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-medium">{l.path}</span><span className="num text-dim">{stamp(l.detectedAt)}</span></div><p className="mt-1">{l.ai.recommendation}</p><p className="mt-1 text-dim">{l.ai.classification}. Metoda: {l.ai.method}.</p>
            <details className="mt-1"><summary className="min-h-8 cursor-pointer text-cyan">Scor de risc {l.risk.score} din 100</summary><ul className="mt-1 grid gap-1">{l.risk.factors.map((f) => <li key={f.name} className="flex justify-between gap-4"><span className="text-soft">{f.name}: {f.detail}</span><span className="num">{num(f.points, 1)}</span></li>)}</ul></details></li>))}</ul> : <div className="mt-3"><Empty title="Nicio oportunitate de analizat încă">Analiza se face pentru fiecare diferență care se apropie de costuri.</Empty></div>}
      </Panel>
    </div>
  );
}
