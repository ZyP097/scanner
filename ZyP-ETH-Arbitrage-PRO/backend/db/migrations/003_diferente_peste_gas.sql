-- Analizatorul numara de acum numai diferentele care acopera si gasul, nu doar comisionul Aave. Masurat pe retea: cele mai mici raman deschise
-- secunde intregi fiindca nu le vrea nimeni, iar cele care acopera gasul sunt luate in cel mult un bloc. Randurile vechi raman, dar nu se mai folosesc.
ALTER TABLE market_gaps ADD COLUMN worth_usd double precision;
