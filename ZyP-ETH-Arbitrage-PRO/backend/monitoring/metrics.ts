/** Metrici in formatul text Prometheus, fara dependinte. */
type Labels = Record<string, string>;
interface Metric { help: string; type: "counter" | "gauge"; values: Map<string, number> }

export class Metrics {
  private readonly all = new Map<string, Metric>();
  private static key(l: Labels) { const k = Object.keys(l).sort(); return k.length ? `{${k.map((n) => `${n}="${String(l[n]).replace(/[\\"\n]/g, "_")}"`).join(",")}}` : ""; }
  private metric(name: string, type: Metric["type"], help: string) { let m = this.all.get(name); if (!m) { m = { help, type, values: new Map() }; this.all.set(name, m); } return m; }
  inc(name: string, help: string, labels: Labels = {}, by = 1) { const m = this.metric(name, "counter", help), k = Metrics.key(labels); m.values.set(k, (m.values.get(k) ?? 0) + by); }
  set(name: string, help: string, value: number, labels: Labels = {}) { if (Number.isFinite(value)) this.metric(name, "gauge", help).values.set(Metrics.key(labels), value); }
  value(name: string, labels: Labels = {}) { return this.all.get(name)?.values.get(Metrics.key(labels)) ?? 0; }
  text() { return [...this.all].map(([n, m]) => `# HELP ${n} ${m.help}\n# TYPE ${n} ${m.type}\n${[...m.values].map(([k, v]) => `${n}${k} ${v}`).join("\n")}`).join("\n") + "\n"; }
}
