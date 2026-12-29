import { fromNumber, toNumber } from "../shared/util.js";

/** Oferta: cat platim in plus pe unitatea de gas si cat inseamna in total, daca se consuma tot gasul estimat. */
export interface Bid { perGasWei: bigint; usd: number }

/**
 * Din 23 septembrie 2026 Arbitrum One ordoneaza tranzactiile dupa prima oferita pe unitatea de gas (Priority Gas Auction), in runde
 * de 125 ms; la prime egale conteaza ora sosirii. Cine nu ofera nimic trece dupa toti cei care ofera. Oferta noastra este o parte din
 * castigul care ramane peste profitul net minim, deci nu poate cobori profitul sub acel minim, si are un plafon in dolari.
 * https://docs.arbitrum.io/how-arbitrum-works/priority-gas-auction/pga
 */
export function auctionBid(p: { surplusUsd: number; shareBps: number; maxUsd: number; units: bigint; ethUsd: number }): Bid {
  const usd = Math.max(0, Math.min(p.maxUsd, (p.surplusUsd * p.shareBps) / 10_000)), perGasWei = p.units > 0n ? fromNumber(usd / p.ethUsd, 18) / p.units : 0n;
  return { perGasWei, usd: toNumber(perGasWei * p.units, 18) * p.ethUsd };
}
