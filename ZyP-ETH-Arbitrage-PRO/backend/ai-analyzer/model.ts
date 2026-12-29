import { mean } from "../shared/util.js";

export interface Metrics { samples: number; positives: number; brier: number; baselineBrier: number; logLoss: number; auc: number | null; calibration: { from: number; to: number; predicted: number; observed: number; n: number }[] }

const sigmoid = (z: number) => 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, z))));

/** Regresie logistica cu penalizare L2, antrenata prin gradient. Simpla dinadins: fiecare pondere poate fi citita si verificata. */
export class LogisticModel {
  weights: number[] = [];
  bias = 0;
  private center: number[] = [];
  private scale: number[] = [];

  constructor(readonly features: string[]) {}

  train(X: number[][], y: number[], { l2 = 1e-2, steps = 600, rate = 0.3 } = {}): this {
    const n = X.length, k = this.features.length;
    this.center = this.features.map((_, j) => mean(X.map((r) => r[j])));
    this.scale = this.features.map((_, j) => Math.sqrt(mean(X.map((r) => (r[j] - this.center[j]) ** 2))) || 1);
    const Z = X.map((r) => this.standard(r));
    this.weights = Array(k).fill(0); this.bias = 0;
    for (let s = 0; s < steps; s++) {
      const g = Array(k).fill(0); let gb = 0;
      for (let i = 0; i < n; i++) {
        const e = this.raw(Z[i]) - y[i];
        for (let j = 0; j < k; j++) g[j] += e * Z[i][j];
        gb += e;
      }
      for (let j = 0; j < k; j++) this.weights[j] -= rate * (g[j] / n + l2 * this.weights[j]);
      this.bias -= rate * (gb / n);
    }
    return this;
  }
  private standard(x: number[]) { return x.map((v, j) => (v - this.center[j]) / this.scale[j]); }
  private raw(z: number[]) { return sigmoid(this.bias + z.reduce((s, v, j) => s + v * this.weights[j], 0)); }
  predict(x: number[]): number { return this.raw(this.standard(x)); }
  /** Cat a impins fiecare caracteristica probabilitatea, in unitati de log-sansa. */
  explain(x: number[]) { const z = this.standard(x); return this.features.map((name, j) => ({ name, effect: z[j] * this.weights[j] })).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect)); }
  toJSON() { return { features: this.features, weights: this.weights, bias: this.bias, center: this.center, scale: this.scale }; }
}

/** Masoara modelul pe date pe care nu le-a vazut la antrenare. baselineBrier = cat ar gresi cineva care spune mereu media. */
export function evaluate(p: number[], y: number[], baseRate: number): Metrics {
  const n = y.length, positives = y.reduce((a, b) => a + b, 0), eps = 1e-9;
  const calibration = [];
  for (let b = 0; b < 5; b++) {
    const idx = p.map((v, i) => [v, i] as const).filter(([v]) => v >= b / 5 && (v < (b + 1) / 5 || b === 4)).map(([, i]) => i);
    if (idx.length) calibration.push({ from: b / 5, to: (b + 1) / 5, predicted: mean(idx.map((i) => p[i])), observed: mean(idx.map((i) => y[i])), n: idx.length });
  }
  let auc: number | null = null;
  if (positives && positives < n) {
    const order = p.map((v, i) => [v, y[i]] as const).sort((a, b) => a[0] - b[0]); let rank = 0;
    for (let i = 0; i < n;) { let j = i; while (j < n && order[j][0] === order[i][0]) j++; const avg = (i + 1 + j) / 2; for (let k = i; k < j; k++) if (order[k][1]) rank += avg; i = j; }
    auc = (rank - (positives * (positives + 1)) / 2) / (positives * (n - positives));
  }
  return {
    samples: n, positives, brier: mean(p.map((v, i) => (v - y[i]) ** 2)), baselineBrier: mean(y.map((v) => (baseRate - v) ** 2)),
    logLoss: -mean(p.map((v, i) => (y[i] ? Math.log(v + eps) : Math.log(1 - v + eps)))), auc, calibration,
  };
}

/** Intervalul Wilson de 95% pentru o proportie: corect si cand sunt putine observatii. */
export function wilson(successes: number, n: number): [number, number] {
  if (!n) return [0, 1];
  const z = 1.96, p = successes / n, d = 1 + z ** 2 / n, c = p + z ** 2 / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + z ** 2 / (4 * n ** 2));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}
