-- Din 23 septembrie 2026 ordinea tranzactiilor pe Arbitrum One se liciteaza. Oferta este pastrata separat de gasul de baza:
-- la o tranzactie reusita este platita din castig, la una anulata este o pierdere si intra in bugetul zilnic.
ALTER TABLE transactions ADD COLUMN priority_fee_wei numeric(78, 0), ADD COLUMN priority_fee_usd double precision;
