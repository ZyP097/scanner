import { JsonRpcApiProvider, Network, type JsonRpcError, type JsonRpcPayload, type JsonRpcResult } from "ethers";
import { errorText, sleep } from "../shared/util.js";

export interface EndpointStatus { host: string; ok: boolean; latencyMs: number | null; failures: number; cooldownUntil: number; lastError: string | null; requests: number; lastBlock: number }
interface Endpoint extends EndpointStatus { url: string; wrongNetwork: boolean; check?: Promise<void> }

/** Erori care tin de cerere, nu de server: nu are rost sa o repetam in alta parte. */
const FINAL = /revert|out of gas|insufficient funds|nonce too|already known|underpriced|invalid opcode|intrinsic gas|max fee per gas|fee cap|block base fee|exceeds block gas limit/i;

/**
 * Furnizor ethers.js peste mai multe servere RPC. Fiecare cerere pleaca la cel mai bun server; daca acesta nu raspunde,
 * ia o pauza tot mai lunga si cererea trece la urmatorul.
 */
export class FailoverProvider extends JsonRpcApiProvider {
  readonly endpoints: Endpoint[];
  onError?: (host: string, message: string) => void;
  private readonly timeoutMs: number;
  private readonly chainId: number;

  constructor(urls: string[], chainId: number, timeoutMs = 6_000) {
    const network = Network.from(chainId);
    super(network, { staticNetwork: network, batchMaxCount: 1, cacheTimeout: -1 });
    if (!urls.length) throw new Error("Nu este configurat niciun server RPC");
    this.timeoutMs = timeoutMs; this.chainId = chainId;
    this.endpoints = urls.map((url) => ({ url, host: hostOf(url), ok: true, latencyMs: null, failures: 0, cooldownUntil: 0, lastError: null, requests: 0, lastBlock: 0, wrongNetwork: false }));
    this._start(); // reteaua este fixata: nu mai asteptam detectarea ei
  }

  status(): EndpointStatus[] {
    return this.endpoints.map(({ url: _url, check: _check, wrongNetwork, ...s }) => ({ ...s, ok: !wrongNetwork && s.cooldownUntil <= Date.now() && s.failures < 3 }));
  }

  private ranked(): Endpoint[] {
    const now = Date.now(), ours = this.endpoints.filter((e) => !e.wrongNetwork), up = ours.filter((e) => e.cooldownUntil <= now);
    return (up.length ? up : ours).slice().sort((a, b) => (a.latencyMs ?? 150) + a.failures * 200 - (b.latencyMs ?? 150) - b.failures * 200);
  }

  /** Un server de pe alta retea ar da preturi si solduri false. Il intrebam o data; daca nu este al nostru, nu il mai folosim deloc. */
  private async verify(e: Endpoint) {
    const r = await fetch(e.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }), signal: AbortSignal.timeout(this.timeoutMs) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const j = (await r.json()) as { result?: unknown }; if (typeof j.result !== "string") throw new Error("nu spune pe ce rețea este");
    if (Number(j.result) !== this.chainId) { e.wrongNetwork = true; throw new Error(`este pe altă rețea (chainId ${Number(j.result)}), nu îl folosesc`); }
  }

  /** Mesajul erorii, fara adresa completa: ea poate contine cheia furnizorului. */
  private readable(e: Endpoint, err: unknown) { return errorText(err).split(e.url).join(e.host); }

  private async post(e: Endpoint, payload: JsonRpcPayload): Promise<JsonRpcResult | JsonRpcError> {
    await (e.check ??= this.verify(e).catch((x) => { e.check = undefined; throw x; }));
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
    return Promise.all((Array.isArray(payload) ? payload : [payload]).map(async (p) => (await this.deliver(p)).answer));
  }

  private request(method: string, params: unknown[]): JsonRpcPayload { return { id: ++this.asked, jsonrpc: "2.0", method, params: params as any[] }; }
  private asked = 1_000_000;

  /** Ca send(), dar spune si ce server a raspuns; avoid = serverul pe care vrem sa-l ocolim. */
  async ask(method: string, params: unknown[], avoid?: string): Promise<{ result: any; host: string }> {
    const payload = this.request(method, params), { answer, host } = await this.deliver(payload, avoid);
    if ("error" in answer && answer.error) throw this.getRpcError(payload, answer);
    return { result: (answer as JsonRpcResult).result, host };
  }

  /** Intreaba toate serverele si intoarce fiecare raspuns care nu este gol: cel mai rapid server poate sa nu aiba inca ultimul bloc, iar unul singur poate gresi. */
  async askEach(method: string, params: unknown[]): Promise<any[]> {
    const answers = await Promise.all(this.endpoints.filter((e) => !e.wrongNetwork).map(async (e) => { try { const j = (await this.post(e, this.request(method, params))) as JsonRpcResult & JsonRpcError; return j.error ? null : j.result; } catch { return null; } }));
    return answers.filter((x) => x !== null && x !== undefined);
  }

  /** Un server care raspunde, dar a ramas la un bloc vechi: il lasam deoparte un minut. */
  setAside(host: string, why: string) { const e = this.endpoints.find((x) => x.host === host); if (e) { e.lastError = why; e.cooldownUntil = Date.now() + 60_000; this.onError?.(host, why); } }

  private async deliver(payload: JsonRpcPayload, avoid?: string): Promise<{ answer: JsonRpcResult | JsonRpcError; host: string }> {
    let last = "niciun server";
    // o tranzactie semnata poate fi retrimisa fara risc: are acelasi nonce, deci reteaua o accepta o singura data
    for (let round = 0; round < 2; round++) {
      for (const e of this.ranked()) {
        if (e.host === avoid) continue;
        try { return { answer: await this.post(e, payload), host: e.host }; } catch (err) {
          last = this.readable(e, err); e.failures++; e.lastError = last;
          e.cooldownUntil = Date.now() + Math.min(60_000, 500 * 2 ** e.failures);
          this.onError?.(e.host, last);
        }
      }
      await sleep(250);
    }
    return { answer: { id: payload.id, error: { code: -32000, message: `Toate serverele RPC au eșuat: ${last}` } }, host: "" };
  }

  /** eth_call cu cod imprumutat (state override), pe un bloc ales. */
  async callWithOverride(tx: { to: string; data: string; from?: string; gas?: string }, block: string, overrides: Record<string, { code?: string; balance?: string }>): Promise<string> {
    return this.send("eth_call", [tx, block, overrides]);
  }
}
const hostOf = (u: string) => { try { return new URL(u).host; } catch { return "adresă greșită"; } };
