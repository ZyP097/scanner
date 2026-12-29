-- Din 23 septembrie 2026 ordinea tranzactiilor pe Arbitrum One se liciteaza. Oferta este pastrata separat de gasul de baza:
-- la o tranzactie reusita este platita din castig, la una anulata este o pierdere si intra in bugetul zilnic.
ALTER TABLE transactions ADD COLUMN priority_fee_wei numeric(78, 0), ADD COLUMN priority_fee_usd double precision;
-- CANCELLED = semnata, dar oprita inainte sa plece. DROPPED = trimisa, dar negasita in retea.
ALTER TABLE transactions DROP CONSTRAINT transactions_status_check, ADD CONSTRAINT transactions_status_check CHECK (status IN ('PENDING', 'SUCCESS', 'REVERTED', 'REPLACED', 'DROPPED', 'CANCELLED'));
-- Diferentele vazute pe o retea de proba nu spun nimic despre concurenta de pe piata reala, deci nu intra in sansa de executie din LIVE
ALTER TABLE market_gaps ADD COLUMN test boolean NOT NULL DEFAULT false;
