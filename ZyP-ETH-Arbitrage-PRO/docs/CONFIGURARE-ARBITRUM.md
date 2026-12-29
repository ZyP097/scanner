# Configurarea pentru Arbitrum One

## Adresele

Singura sursă de adrese este [`config/arbitrum.json`](../config/arbitrum.json). Aceleași valori sunt folosite de contracte, de teste și de motor. [`ADRESE.md`](ADRESE.md) conține dovada pentru fiecare: contractele se recunosc reciproc pe rețea.

Verificarea se poate reface oricând, iar motorul o repetă singur din oră în oră:

```bash
ARBITRUM_FORK_RPC_URL=https://... npx hardhat run scripts/verify-addresses.ts --network fork
```

## Rolurile

| Rol | Cine | Ce poate | Ce nu poate |
| --- | --- | --- | --- |
| Administrator (`ADMIN_ADDRESS`) | Un multisig Safe | Limite, liste, oprire, pornire, retragere cu sistemul oprit | Să cheltuie împrumuturi; schimbarea lui durează 48 de ore |
| Executor (`EXECUTOR_ADDRESS`) | Portofelul botului | Să ceară un arbitraj, în limitele fixate | Să schimbe limite, să retragă, să aleagă unde merge profitul |
| Gardian (`GUARDIAN_ADDRESS`) | Un portofel de pe telefonul tău | Să oprească | Să repornească |
| Trezorerie (`TREASURY_ADDRESS`) | Portofelul tău rece | Primește profitul | Nimic altceva |

Portofelul botului ține doar ETH pentru gas. Dacă îi este furată cheia, hotul poate consuma gasul, dar nu poate lua profitul sau împrumutul.

## Publicarea contractelor

> Nu publica pentru bani reali înainte de un audit extern. Ordinea completă este în [LANSARE.md](LANSARE.md).

```bash
# 1. Repetiție completă, pe o copie a rețelei. Nu costă nimic.
ARBITRUM_FORK_RPC_URL=https://... npx hardhat run scripts/deploy.ts --network fork

# 2. Costul real, fără nicio cheie.
ADMIN_ADDRESS=0x... TREASURY_ADDRESS=0x... EXECUTOR_ADDRESS=0x... GUARDIAN_ADDRESS=0x... \
  npx hardhat run scripts/deploy.ts --network arbitrumRead

# 3. Publicarea. Cheia portofelului care plătește stă în seiful criptat al Hardhat, nu într-un fișier.
npx hardhat keystore set DEPLOYER_PRIVATE_KEY
npx hardhat keystore set ARBITRUM_RPC_URL
CONFIRM_DEPLOY=PUBLICA ADMIN_ADDRESS=0x... ... npx hardhat run scripts/deploy.ts --network arbitrum

# 4. Configurarea. Fără confirmare arată doar ce lipsește și scrie fișierul pentru multisig.
npx hardhat run scripts/configure.ts --network arbitrumRead

# 5. Codul sursă pe Arbiscan.
ARBISCAN_API_KEY=... npx hardhat run scripts/verify.ts --network arbitrumRead
```

La pasul 4, dacă administratorul este un multisig, încarcă `deployments/arbitrum-safe.json` în Safe, la **Transaction Builder**, și semnați o singură dată toți pașii. Scriptul poate fi rulat din nou oricând: arată numai ce lipsește.

Contractul pornește **oprit** și niciun script nu îl deschide. `unpause()` rămâne o decizie separată a administratorului.

## Limitele

| Limită | În contract | În motor (Setări) |
| --- | --- | --- |
| Împrumut maxim | 50 WETH sau 75.000 USDC | 25.000 $ |
| Volum pe zi | 500 WETH sau 750.000 USDC | 250.000 $ |
| Profit minim | 0,0005 WETH sau 0,75 USDC, înainte de gas | 0,50 $ după toate costurile. Motorul le respectă pe amândouă |
| Oferta pentru ordine | – | jumătate din câștigul de peste minim, cel mult 2 $ |
| Slippage | 0,5%, cel mult 2% | 0,5% |
| Abatere față de Chainlink | 2%, cel mult 10% | 2% |

Limitele din contract se schimbă din `config/arbitrum.json`, înainte de `configure.ts`, sau direct de administrator. Contractul le aplică și dacă motorul este compromis.

## Serverele RPC

`RPC_URLS` acceptă mai multe adrese. Cele publice, puse implicit, sunt bune pentru simulare, dar răspund uneori cu „prea multe cereri”. Pentru LIVE folosește un furnizor plătit, cu WebSocket în `WS_RPC_URL`.

În LIVE, tranzacția pleacă și direct la sequencerul Arbitrum (`USE_SEQUENCER_ENDPOINT=true`), fără să aștepte furnizorul RPC. Asta nu garantează ordinea: pe Arbitrum trece primul cine oferă mai mult pe unitatea de gas ([cum funcționează](ARHITECTURA.md#cine-trece-primul)). Dacă alt bot ajunge primul, tranzacția se anulează și costă gasul consumat până acolo, cu partea lui din ofertă.
