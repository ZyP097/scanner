import { JsonRpcApiProvider, Network, type JsonRpcError, type JsonRpcPayload, type JsonRpcResult } from "ethers";
import { errorText, sleep } from "../shared/util.js";

export interface EndpointStatus { host: string; ok: boolean; latencyMs: number | null; failures: number; cooldownUntil: number; lastError: string | null; requests: number; lastBlock: number }
interface Endpoint extends EndpointStatus { url: string }

/** Erori care tin de cerere, nu de server: nu are rost sa o repetam in alta parte. */
const FINAL = /revert|out of gas|insufficient funds|nonce too|already known|underpriced|invalid opcode|intrinsic gas/i;

/**
 * Furnizor ethers.js peste mai multe servere RPC. Fiecare cerere pleaca la cel mai bun server; daca acesta nu raspunde,
 * ia o pauza tot mai lunga si cererea trece la urmatorul.
 */
export class FailoverProvider extends JsonRpcApiProvider {
  readonly endpoints: Endpoint[];
  onError?: (host: string, message: string) => void;
  private readonly timeoutMs: number;

  constructor(urls: string[], chainId: number, timeoutMs = 6_000) {
    const network = Network.from(chainId);
    super(network, { staticNetwork: network, batchMaxCount: 1, cacheTimeout: -1 });
    if (!urls.length) throw new Error("Nu este configurat niciun server RPC");
    this.timeoutMs = timeoutMs;
    this.endpoints = urls.map((url) => ({ url, host: hostOf(url), ok: true, latencyMs: null, failures: 0, cooldownUntil: 0, lastError: null, requests: 0, lastBlock: 0 }));
    this._start(); // reteaua este fixata: nu mai asteptam detectarea ei
  }

  status(): EndpointStatus[] {
    return this.endpoints.map(({ url: _url, ...s }) => ({ ...s, ok: s.cooldownUntil <= Date.now() && s.failures < 3 }));
  }

  private ranked(): Endpoint[] {
    const now = Date.now(), up = this.endpoints.filter((e) => e.cooldownUntil <= now);
    return (up.length ? up : this.endpoints).slice().sort((a, b) => (a.latencyMs ?? 150) + a.failures * 200 - (b.latencyMs ?? 150) - b.failures * 200);
  }

  private async post(e: Endpoint, payload: JsonRpcPayload): Promise<JsonRpcResult | JsonRpcError> {
    const t = performance.now();
    e.requests++;
    const r = await fetch(e.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(this.timeoutMs) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as JsonRpcResult & JsonRpcError;
    if (j.error && !FINAL.test(JSON.stringify(j.error))) throw new Error(j.error.message ?? "eroare RPC");
    const ms = performance.now() - t;
    e.latencyMs = e.latencyMs === null ? ms : e.latencyMs * 0.8 + ms * 0.2;
    e.failures = 0;
    if (payload.method === "eth_blockNumber" && typeof j.result === "string") e.lastBlock = Number(j.result);
    return j;
  }

  override async _send(payload: JsonRpcPayload | JsonRpcPayload[]): Promise<(JsonRpcResult | JsonRpcError)[]> {
    return Promise.all((Array.isArray(payload) ? payload : [payload]).map((p) => this.deliver(p)));
  }

  private async deliver(payload: JsonRpcPayload): Promise<JsonRpcResult | JsonRpcError> {
    let last = "niciun server";
    // o tranzactie semnata poate fi retrimisa fara risc: are acelasi nonce, deci reteaua o accepta o singura data
    for (let round = 0; round < 2; round++) {
      for (const e of this.ranked()) {
        try { return await this.post(e, payload); } catch (err) {
          last = errorText(err); e.failures++; e.lastError = last;
          e.cooldownUntil = Date.now() + Math.min(60_000, 500 * 2 ** e.failures);
          this.onError?.(e.host, last);
        }
      }
      await sleep(250);
    }
    return { id: payload.id, error: { code: -32000, message: `Toate serverele RPC au esuat: ${last}` } };
  }

  /** eth_call cu cod imprumutat (state override), pe un bloc ales. */
  async callWithOverride(tx: { to: string; data: string; from?: string; gas?: string }, block: string, overrides: Record<string, { code?: string; balance?: string }>): Promise<string> {
    return this.send("eth_call", [tx, block, overrides]);
  }
}
const hostOf = (u: string) => { try { return new URL(u).host; } catch { return "adresa gresita"; } };
