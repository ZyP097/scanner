# Adresele folosite pe Arbitrum One

Generat automat de `scripts/verify-addresses.ts` la blocul 537773984, 2026-12-29 14:45 UTC.
Fiecare adresă se găsește în documentația oficială a protocolului și este confirmată pe rețea: contractele se recunosc reciproc.
Tokenurile sunt cele din agenda oficială Aave; adresele de preț sunt cele de pe data.chain.link.

Surse oficiale: [aave](https://github.com/bgd-labs/aave-address-book/blob/main/src/AaveV3Arbitrum.sol), [uniswap](https://developers.uniswap.org/docs/protocols/v3/deployments/v3-arbitrum-deployments), [camelot](https://docs.camelot.exchange/contracts/arbitrum/one-mainnet/), [chainlinkSequencer](https://docs.chain.link/data-feeds/l2-sequencer-feeds), [chainlinkFeeds](https://data.chain.link/feeds/arbitrum/mainnet/eth-usd).

| Protocol | Contract | Adresă | Stare | Dovada de pe rețea |
| --- | --- | --- | --- | --- |
| Aave V3 | PoolAddressesProvider | [`0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb`](https://arbiscan.io/address/0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb) | confirmat | getPool() = 0x794a61358D6845594F94dc1DB02A252b5b4814aD |
| Aave V3 | Pool | [`0x794a61358D6845594F94dc1DB02A252b5b4814aD`](https://arbiscan.io/address/0x794a61358D6845594F94dc1DB02A252b5b4814aD) | confirmat | ADDRESSES_PROVIDER() = 0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb, comision flash loan 0.05% |
| Uniswap V3 | Factory | [`0x1F98431c8aD98523631AE4a59f267346ea31F984`](https://arbiscan.io/address/0x1F98431c8aD98523631AE4a59f267346ea31F984) | confirmat | feeAmountTickSpacing(100/500/3000/10000) = 1/10/60/200 |
| Uniswap V3 | SwapRouter | [`0xE592427A0AEce92De3Edee1F18E0157C05861564`](https://arbiscan.io/address/0xE592427A0AEce92De3Edee1F18E0157C05861564) | confirmat | factory() = 0x1F98431c8aD98523631AE4a59f267346ea31F984, WETH9() = 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1 |
| Camelot | V2 Router | [`0xc873fEcbd354f5A56E00E710B90EF4201db2448d`](https://arbiscan.io/address/0xc873fEcbd354f5A56E00E710B90EF4201db2448d) | confirmat | factory() = 0x6EcCab422D763aC031210895C81787E87B43A652, WETH() = 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1 |
| Camelot | V2 Factory | [`0x6EcCab422D763aC031210895C81787E87B43A652`](https://arbiscan.io/address/0x6EcCab422D763aC031210895C81787E87B43A652) | confirmat | fondul WETH/USDC = 0x84652bb2539513BAf36e225c930Fdd8eaa63CE27 |
| Camelot | V3 Router | [`0x1F721E2E82F6676FCE4eA07A5958cF098D339e18`](https://arbiscan.io/address/0x1F721E2E82F6676FCE4eA07A5958cF098D339e18) | confirmat | factory() = 0x1a3c9B1d2F0529D97f2afC5136Cc23e58f1FD35B, WNativeToken() = 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1 |
| Camelot | V3 Factory | [`0x1a3c9B1d2F0529D97f2afC5136Cc23e58f1FD35B`](https://arbiscan.io/address/0x1a3c9B1d2F0529D97f2afC5136Cc23e58f1FD35B) | confirmat | fondul WETH/USDC = 0xB1026b8e7276e7AC75410F1fcbbe21796e8f7526 |
| Camelot | V4 Router | [`0x4ee15342d6Deb297c3A2aA7CFFd451f788675F53`](https://arbiscan.io/address/0x4ee15342d6Deb297c3A2aA7CFFd451f788675F53) | confirmat | factory() = 0xBefC4b405041c5833f53412fF997ed2f697a2f37, WNativeToken() = 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1 |
| Camelot | V4 Factory | [`0xBefC4b405041c5833f53412fF997ed2f697a2f37`](https://arbiscan.io/address/0xBefC4b405041c5833f53412fF997ed2f697a2f37) | confirmat | fondul WETH/USDC = 0x20CdEA535dcF2B93BcE5e4dB8786Ac5163E28d81 |
| Chainlink | Sequencer Uptime Feed | [`0xFdB631F5EE196F0ed6FAa767959853A9F217697D`](https://arbiscan.io/address/0xFdB631F5EE196F0ed6FAa767959853A9F217697D) | confirmat | "L2 Sequencer Uptime Status Feed", raspuns 0, functioneaza din 2026-05-20 |
| Tokenuri | WETH | [`0x82aF49447D8a07e3bd95BD0d56f35241523fBab1`](https://arbiscan.io/address/0x82aF49447D8a07e3bd95BD0d56f35241523fBab1) | confirmat | symbol() = WETH, decimals() = 18 |
| Chainlink | ETH / USD | [`0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612`](https://arbiscan.io/address/0x639Fe6ab55C921f74e7fac1ee960C0B6293ba612) | confirmat | "ETH / USD", pret 1548.5982, actualizat acum 68 s |
| Tokenuri | USDC | [`0xaf88d065e77c8cC2239327C5EDb3A432268e5831`](https://arbiscan.io/address/0xaf88d065e77c8cC2239327C5EDb3A432268e5831) | confirmat | symbol() = USDC, decimals() = 6 |
| Chainlink | USDC / USD | [`0x50834F3163758fcC1Df9973b6e91f0F0F0434aD3`](https://arbiscan.io/address/0x50834F3163758fcC1Df9973b6e91f0F0F0434aD3) | confirmat | "USDC / USD", pret 0.99977102, actualizat acum 195 s |
| Tokenuri | USDC.e | [`0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8`](https://arbiscan.io/address/0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8) | confirmat | symbol() = USDC, decimals() = 6 |
| Chainlink | USDC / USD (USDC.e) | [`0x50834F3163758fcC1Df9973b6e91f0F0F0434aD3`](https://arbiscan.io/address/0x50834F3163758fcC1Df9973b6e91f0F0F0434aD3) | confirmat | "USDC / USD", pret 0.99977102, actualizat acum 195 s |
| Tokenuri | USDT | [`0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9`](https://arbiscan.io/address/0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9) | confirmat | symbol() = USD₮0, decimals() = 6 |
| Chainlink | USDT / USD | [`0x3f3f5dF88dC9F13eac63DF89EC16ef6e7E25DdE7`](https://arbiscan.io/address/0x3f3f5dF88dC9F13eac63DF89EC16ef6e7E25DdE7) | confirmat | "USDT / USD", pret 0.99908938, actualizat acum 195 s |
| Tokenuri | WBTC | [`0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f`](https://arbiscan.io/address/0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f) | confirmat | symbol() = WBTC, decimals() = 8 |
| Chainlink | WBTC / USD | [`0xd0C7101eACbB49F3deCcCc166d238410D6D46d57`](https://arbiscan.io/address/0xd0C7101eACbB49F3deCcCc166d238410D6D46d57) | confirmat | "WBTC / USD", pret 48270.880, actualizat acum 116 s |
| Tokenuri | ARB | [`0x912CE59144191C1204E64559FE8253a0e49E6548`](https://arbiscan.io/address/0x912CE59144191C1204E64559FE8253a0e49E6548) | confirmat | symbol() = ARB, decimals() = 18 |
| Chainlink | ARB / USD | [`0xb2A824043730FE05F3DA2efaFa1CBbe83fa548D6`](https://arbiscan.io/address/0xb2A824043730FE05F3DA2efaFa1CBbe83fa548D6) | confirmat | "ARB / USD", pret 0.097026330, actualizat acum 85 s |
| Tokenuri | LINK | [`0xf97f4df75117a78c1A5a0DBb814Af92458539FB4`](https://arbiscan.io/address/0xf97f4df75117a78c1A5a0DBb814Af92458539FB4) | confirmat | symbol() = LINK, decimals() = 18 |
| Chainlink | LINK / USD | [`0x86E53CF1B870786351Da77A57575e79CB55812CB`](https://arbiscan.io/address/0x86E53CF1B870786351Da77A57575e79CB55812CB) | confirmat | "LINK / USD", pret 7.5608123, actualizat acum 367 s |
| Tokenuri | DAI | [`0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1`](https://arbiscan.io/address/0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1) | confirmat | symbol() = DAI, decimals() = 18 |
| Chainlink | DAI / USD | [`0xc5C8E77B397E531B8EC06BFb0048328B30E9eCfB`](https://arbiscan.io/address/0xc5C8E77B397E531B8EC06BFb0048328B30E9eCfB) | confirmat | "DAI / USD", pret 0.99973532, actualizat acum 72875 s |
