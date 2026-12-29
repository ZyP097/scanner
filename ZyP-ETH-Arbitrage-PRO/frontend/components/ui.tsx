"use client";
import type { ReactNode } from "react";

export const Panel = ({ children, className = "" }: { children: ReactNode; className?: string }) => <section className={`rounded-lg bg-panel p-4 sm:p-5 ${className}`}>{children}</section>;
export const Note = ({ children }: { children: ReactNode }) => <p className="max-w-[68ch] text-[14px] text-soft">{children}</p>;

/** Punctul arata starea, cuvantul o spune: culoarea nu este niciodata singurul semn. */
export function State({ value }: { value: string }) {
  const good = /^(ONLINE|ACTIV|CONFIGURAT|MODEL ACTIV)$/.test(value), bad = /^(OFFLINE|OPRIT|OPRIT DE SIGURANTA|EROARE)$/.test(value);
  const words: Record<string, string> = { ONLINE: "Online", OFFLINE: "Offline", OPRIT: "Oprit", "OPRIT DE SIGURANTA": "Oprit de siguranță", DEZACTIVAT: "Dezactivat", ACTIV: "Activ", NECUNOSCUT: "Necunoscut", "FARA DATE": "Fără date", NECONFIGURAT: "Neconfigurat", CONFIGURAT: "Configurat", EROARE: "Eroare", "STRANGE DATE": "Strânge date", "FRECVENTE OBSERVATE": "Frecvențe observate", "MODEL ACTIV": "Model activ" };
  return <span className="inline-flex items-center gap-2 whitespace-nowrap"><span aria-hidden className={`size-2 rounded-full ${good ? "bg-gain" : bad ? "bg-loss" : "bg-dim"}`} />{words[value] ?? value}</span>;
}
/** O suma cu semn: verde castig, rosu pierdere, mereu cu + sau −. */
export const Signed = ({ value, text, className = "" }: { value: number; text: string; className?: string }) => <span className={`num ${value > 0 ? "text-gain" : value < 0 ? "text-loss-ink" : "text-ink"} ${className}`}>{text}</span>;
export function Fact({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <div className="min-w-0"><dt className="text-[13px] text-dim">{label}</dt><dd className="mt-0.5 text-[17px] font-semibold tracking-tight">{children}</dd>{hint && <dd className="mt-0.5 text-[13px] text-dim">{hint}</dd>}</div>;
}
export function Empty({ title, children }: { title: string; children: ReactNode }) { return <div className="rounded-lg border border-dashed border-line px-4 py-8 text-center"><p className="font-medium">{title}</p><p className="mx-auto mt-1 max-w-[52ch] text-[14px] text-soft">{children}</p></div>; }
export function Button({ children, onClick, tone = "plain", disabled, type = "button" }: { children: ReactNode; onClick?: () => void; tone?: "plain" | "main" | "danger"; disabled?: boolean; type?: "button" | "submit" }) {
  const look = { plain: "bg-raised text-ink hover:bg-line", main: "bg-cyan text-ground hover:opacity-90", danger: "bg-loss text-ground hover:opacity-90" }[tone];
  return <button type={type} onClick={onClick} disabled={disabled} className={`min-h-11 rounded-md px-4 text-[15px] font-semibold disabled:bg-raised disabled:text-dim ${look}`}>{children}</button>;
}
export const SimulationTag = ({ children = "simulare" }: { children?: ReactNode }) => <span className="inline-block rounded bg-violet px-1.5 py-0.5 text-[12px] font-medium leading-none text-ink">{children}</span>;
