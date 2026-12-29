"use client";
import { useMemo } from "react";
import { Chart } from "@/components/Chart";
import { Empty, Fact, Note, Panel, SimulationTag } from "@/components/ui";
import { useData } from "@/lib/data";
import { gwei, num, pct, share, usd } from "@/lib/format";

const money = (v: number) => usd(v, true), signedPct = (v: number) => pct(v, true), plain = (v: number) => usd(v);
export default function Profit() {
  const { analytics: a } = useData();
  const daily = useMemo(() => (a?.daily ?? []).map((d) => ({ at: d.day, value: d.netUsd })), [a]), net = useMemo(() => (a?.market ?? []).filter((m) => m.bestNetBps !== null).map((m) => ({ at: m.at, value: m.bestNetBps! })), [a]), eth = useMemo(() => (a?.market ?? []).filter((m) => m.ethUsd !== null).map((m) => ({ at: m.at, value: m.ethUsd! })), [a]), gas = useMemo(() => (a?.gas ?? []).map((g) => ({ at: g.at, value: g.gwei })), [a]);
  if (!a) return <Empty title="Se încarcă situația profitului">Datele vin din baza de date a motorului.</Empty>;
  const l = a.live, s = a.simulation;
  return (
    <div className="grid gap-5">
      <div><h1>Profit</h1><div className="mt-1.5"><Note>Profit realizat înseamnă numai tranzacții live confirmate în rețea, cu banii regăsiți în soldul trezoreriei. Simulările sunt separate și nu se adună aici.</Note></div></div>
      <Panel>
        <h2>Realizat</h2>
        <dl className="mt-3 grid grid-cols-2 gap-5 sm:grid-cols-4"><Fact label="În total">{usd(l.realizedProfitUsd)}</Fact><Fact label="Azi">{usd(l.dailyUsd)}</Fact><Fact label="Săptămâna aceasta">{usd(l.weeklyUsd)}</Fact><Fact label="Luna aceasta">{usd(l.monthlyUsd)}</Fact><Fact label="Volum tranzacționat">{usd(l.volumeUsd)}</Fact><Fact label="Împrumuturi flash">{num(l.flashLoans)}</Fact><Fact label="Gas plătit">{usd(l.gasUsd)}</Fact><Fact label="Profit net mediu">{l.averageNetUsd === null ? "fără tranzacții" : usd(l.averageNetUsd)}</Fact><Fact label="Tranzacții reușite">{num(l.successful)}</Fact><Fact label="Tranzacții eșuate">{num(l.failed)}</Fact><Fact label="Rata reală de reușită">{l.successRate === null ? "fără tranzacții" : share(l.successRate)}</Fact></dl>
      </Panel>
      <Chart title="Profit net pe zi" note="Tranzacții live, după gas." points={daily} kind="bars" format={money} empty="Apare după primele două zile cu tranzacții live." />
      <Panel>
        <h2 className="flex items-center gap-2">Din simulări <SimulationTag /></h2>
        <dl className="mt-3 grid grid-cols-2 gap-5 sm:grid-cols-4"><Fact label="Oportunități găsite">{num(s.opportunities)}</Fact><Fact label="Au trecut toate verificările">{num(s.passedAllChecks)}</Fact><Fact label="Respinse">{num(s.rejected)}</Fact><Fact label="Cel mai bun rezultat net">{s.bestNetUsd === null ? "niciunul" : usd(s.bestNetUsd, true)}</Fact></dl>
        {s.passedAllChecks > 0 && <div className="mt-3"><Note>Dacă toate cele care au trecut verificările ar fi fost prinse la timp, ar fi însumat {usd(s.estimatedNetUsd)}. În realitate, o parte ar fi luate de boți mai rapizi.</Note></div>}
      </Panel>
      <Chart title="Cât lipsește până la profit" note="Rezultatul celui mai bun traseu din fiecare minut, ca procent din suma împrumutată, după toate costurile. Simulat." points={net} kind="zero" format={signedPct} empty="Se adaugă o valoare pe minut cât timp motorul rulează." />
      <div className="grid gap-5 lg:grid-cols-2"><Chart title="Prețul ETH" note="Chainlink, în dolari." points={eth} kind="line" format={plain} empty="Se adaugă o valoare pe minut." height={180} /><Chart title="Prețul gasului pe Arbitrum" note="Prețul de bază al blocului." points={gas} kind="line" format={gwei} step={0.0001} empty="Se adaugă o valoare pe minut." height={180} /></div>
    </div>
  );
}
