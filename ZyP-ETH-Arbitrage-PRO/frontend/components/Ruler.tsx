"use client";
import { usd } from "@/lib/format";

/**
 * Rigla de prag: ce ramane dintr-o diferenta de pret dupa fiecare cost, pe aceeasi scara, cu linia de zero mereu vizibila.
 * Se citeste de sus in jos, ca o scadere.
 */
export function Ruler({ gross, loanFee, gas, bid = 0, server = 0, net }: { gross: number; loanFee: number; gas: number; bid?: number; server?: number; net: number }) {
  const steps = [
    { label: "Diferența de preț, după taxele DEX", from: 0, to: gross, value: gross, color: gross >= 0 ? "bg-cyan" : "bg-loss" },
    { label: "Comisionul Aave", from: gross, to: gross - loanFee, value: -loanFee, color: "bg-violet-ink" },
    { label: "Gasul", from: gross - loanFee, to: gross - loanFee - gas, value: -gas, color: "bg-dim" },
    ...(bid > 0 ? [{ label: "Oferta pentru ordine", from: gross - loanFee - gas, to: gross - loanFee - gas - bid, value: -bid, color: "bg-violet-ink" }] : []),
    ...(server > 0 ? [{ label: "Partea serverului", from: gross - loanFee - gas - bid, to: gross - loanFee - gas - bid - server, value: -server, color: "bg-dim" }] : []),
    { label: net >= 0 ? "Rămâne" : "Lipsește", from: 0, to: net, value: net, color: net >= 0 ? "bg-gain" : "bg-loss" },
  ];
  const ends = steps.flatMap((s) => [s.from, s.to]), lo = Math.min(0, ...ends), hi = Math.max(0, ...ends), pad = (hi - lo || 1) * 0.04, x = (v: number) => ((v - lo + pad) / (hi - lo + 2 * pad)) * 100;
  return (
    <div role="img" aria-label={`Diferență ${usd(gross)}, comision Aave ${usd(loanFee)}, gas ${usd(gas)}${bid > 0 ? `, oferta pentru ordine ${usd(bid)}` : ""}, rezultat net ${usd(net)}`}>
      <div className="grid gap-y-3">
        {steps.map((s, i) => { const last = i === steps.length - 1; return (
          <div key={s.label} className={last ? "border-t border-line pt-3" : ""}>
            <div className="flex items-baseline justify-between gap-3 text-[14px]"><span className={last ? "font-semibold" : "text-soft"}>{s.label}</span><span className={`num ${last ? `text-[17px] font-semibold ${net >= 0 ? "text-gain" : "text-loss-ink"}` : ""}`}>{usd(s.value, true)}</span></div>
            <div className="relative mt-1.5 h-3">
              <div className="absolute inset-y-0 left-0 right-0 my-auto h-px bg-line" />
              <div className={`absolute inset-y-0 rounded-sm ${s.color}`} style={{ left: `${Math.min(x(s.from), x(s.to))}%`, width: `max(3px, ${Math.abs(x(s.to) - x(s.from))}%)` }} />
              <div className="absolute -inset-y-1.5 w-0.5 bg-ink" style={{ left: `calc(${x(0)}% - 1px)` }} />
            </div>
          </div>
        ); })}
      </div>
      <p className="mt-2 text-[13px] text-dim">Linia albă este pragul de zero: abia la dreapta ei începe câștigul.</p>
    </div>
  );
}

/** Varianta pentru un rand de tabel: rezultatul net fata de zero, pe o scara comuna tuturor randurilor. */
export function NetBar({ value, scale }: { value: number; scale: number }) {
  const w = Math.min(50, (Math.abs(value) / (scale || 1)) * 50);
  return <div aria-hidden className="relative h-2 w-full min-w-16"><div className="absolute inset-0 my-auto h-px bg-line" /><div className={`absolute inset-y-0 ${value >= 0 ? "rounded-r-sm bg-gain" : "rounded-l-sm bg-loss"}`} style={value >= 0 ? { left: "50%", width: `max(2px, ${w}%)` } : { right: "50%", width: `max(2px, ${w}%)` }} /><div className="absolute -inset-y-1 left-1/2 w-px bg-ink" /></div>;
}
