-- ZyP ETH Arbitrage PRO: schema initiala
CREATE TABLE tokens (
  address text PRIMARY KEY, symbol text NOT NULL, decimals smallint NOT NULL, feed text NOT NULL, heartbeat integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE dex_pools (
  address text PRIMARY KEY, dex text NOT NULL, label text NOT NULL, token0 text NOT NULL REFERENCES tokens(address), token1 text NOT NULL REFERENCES tokens(address),
  fee_tier integer, liquidity_usd double precision NOT NULL, volume_24h_usd double precision, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE opportunities (
  id text PRIMARY KEY, detected_at timestamptz NOT NULL, block_number bigint NOT NULL, mode text NOT NULL CHECK (mode IN ('SIMULATION', 'TEST', 'LIVE')),
  strategy text NOT NULL, path text NOT NULL, route jsonb NOT NULL, asset text NOT NULL, amount numeric(78, 0) NOT NULL,
  net_profit_usd double precision NOT NULL, gross_profit_usd double precision NOT NULL, gas_usd double precision NOT NULL, loan_fee_usd double precision NOT NULL,
  risk_score smallint NOT NULL, status text NOT NULL, reasons text[] NOT NULL DEFAULT '{}', costs jsonb NOT NULL, risk jsonb NOT NULL, timeline jsonb NOT NULL DEFAULT '[]', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opportunities_time ON opportunities (detected_at DESC);
CREATE TABLE ai_analysis (
  opportunity_id text PRIMARY KEY REFERENCES opportunities(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), classification text NOT NULL,
  execution_probability double precision, method text NOT NULL, samples integer NOT NULL, analysis jsonb NOT NULL
);
-- Fiecare diferenta de pret observata: din aceste date invata analizatorul
CREATE TABLE market_gaps (
  id text PRIMARY KEY, started_at timestamptz NOT NULL, route_id text NOT NULL, dexes text NOT NULL, margin_bps double precision NOT NULL, features double precision[] NOT NULL,
  horizon_ms integer NOT NULL, lifetime_ms integer NOT NULL, survived boolean NOT NULL
);
CREATE INDEX market_gaps_time ON market_gaps (started_at DESC);
-- Numai tranzactii trimise intr-o retea. Simularile nu ajung niciodata aici.
CREATE TABLE transactions (
  hash text PRIMARY KEY, opportunity_id text NOT NULL REFERENCES opportunities(id), mode text NOT NULL CHECK (mode IN ('TEST', 'LIVE')), network text NOT NULL,
  submitted_at timestamptz NOT NULL, confirmed_at timestamptz, block_number bigint, nonce integer NOT NULL, status text NOT NULL CHECK (status IN ('PENDING', 'SUCCESS', 'REVERTED', 'REPLACED', 'DROPPED')),
  asset text NOT NULL, path text NOT NULL, amount numeric(78, 0) NOT NULL, loan_fee numeric(78, 0), gas_used numeric(78, 0), gas_price numeric(78, 0),
  profit numeric(78, 0), gross_profit_usd double precision, net_profit_usd double precision, gas_usd double precision, loan_usd double precision NOT NULL, balance_verified boolean, error text
);
CREATE INDEX transactions_time ON transactions (submitted_at DESC);
CREATE TABLE gas_stats (at timestamptz PRIMARY KEY, gwei double precision NOT NULL, block_number bigint);
CREATE TABLE market_samples (
  at timestamptz PRIMARY KEY, eth_usd double precision, best_net_usd double precision, best_route text, best_margin_bps double precision, pools integer NOT NULL, routes integer NOT NULL, scans integer NOT NULL
);
CREATE TABLE system_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), type text NOT NULL, severity text NOT NULL, message text NOT NULL, data jsonb);
CREATE INDEX system_events_time ON system_events (at DESC);
CREATE TABLE security_logs (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), actor text NOT NULL, action text NOT NULL, ok boolean NOT NULL, detail jsonb);
CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), updated_by text NOT NULL);
-- Profitul realizat vine numai din tranzactii LIVE confirmate, cu soldul verificat
CREATE VIEW daily_profit AS
  SELECT date_trunc('day', confirmed_at) AS day, count(*) FILTER (WHERE status = 'SUCCESS') AS successful, count(*) FILTER (WHERE status = 'REVERTED') AS failed,
    coalesce(sum(net_profit_usd) FILTER (WHERE status = 'SUCCESS' AND balance_verified), 0) - coalesce(sum(gas_usd) FILTER (WHERE status = 'REVERTED'), 0) AS net_usd,
    coalesce(sum(gas_usd), 0) AS gas_usd, coalesce(sum(loan_usd) FILTER (WHERE status = 'SUCCESS'), 0) AS volume_usd
  FROM transactions WHERE mode = 'LIVE' AND confirmed_at IS NOT NULL GROUP BY 1;
