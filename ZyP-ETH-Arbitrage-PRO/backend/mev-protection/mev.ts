import type { NetworkConfig } from "../config/network.js";
import type { CostBreakdown } from "../shared/types.js";
import { errorText } from "../shared/util.js";

export interface MevAssessment { exposureUsd: number; worstCaseProfitUsd: number; channel: string }

/**
 * Pe Arbitrum One sequencerul nu are un mempool public, deci un atacator nu vede tranzactia inainte sa fie ordonata.
 * Riscul real este altul: cineva mai rapid ia aceeasi ocazie. Nicio cale privata nu elimina complet acest risc.
 * Cat poate lua un atacator in cel mai rau caz: toleranta de slippage, dar nu sub profitul minim, fiindca acolo contractul anuleaza totul.
 */
export function assessMev(costs: CostBreakdown, minProfitUsd: number, privateChannel: boolean): MevAssessment {
  return {
    exposureUsd: costs.mevExposureUsd,
    worstCaseProfitUsd: Math.max(minProfitUsd, costs.netProfitUsd - costs.mevExposureUsd),
    channel: privateChannel ? "direct la sequencerul Arbitrum" : "prin serverul RPC configurat",
  };
}

/** Sequencerul accepta numai eth_sendRawTransaction. Verificam ca raspunde, fara sa trimitem o tranzactie valida. */
export async function checkSequencerEndpoint(net: NetworkConfig): Promise<{ ok: boolean; detail: string }> {
  try {
    const r = await fetch(net.sequencerEndpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: ["0x"] }), signal: AbortSignal.timeout(5_000) });
    const j = (await r.json()) as { error?: { message?: string } };
    return { ok: !!j.error, detail: j.error?.message ?? "răspuns neașteptat" };
  } catch (e) { return { ok: false, detail: errorText(e) }; }
}
