// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {CamelotAdapter} from "../CamelotAdapter.sol";
import {UniswapAdapter} from "../UniswapAdapter.sol";
import {ZyPArbitrage} from "../ZyPArbitrage.sol";
import {IAavePool, IFlashLoanSimpleReceiver, IPoolAddressesProvider} from "../interfaces/IAaveV3.sol";
import {IDexAdapter} from "../interfaces/IDexAdapter.sol";
import {ArbitrageTypes} from "../libraries/ArbitrageTypes.sol";

/// @title Simulator
/// @notice NU se publica pe nicio retea. Backend-ul il ruleaza prin eth_call cu "state override": serverul RPC ii
/// imprumuta temporar codul, executa pe starea reala a retelei si arunca totul la final. Asa putem rula exact
/// contractul nostru, cu imprumutul Aave si fondurile reale, fara deployment, fara cheie si fara bani.
contract SimulationLens is IFlashLoanSimpleReceiver {
    using SafeERC20 for IERC20;

    enum Dex {
        Uniswap,
        Camelot
    }

    struct Network {
        address addressesProvider;
        address sequencerFeed;
        address uniswapRouter;
        address camelotV4Router;
        address camelotV3Router;
        address camelotV2Router;
    }

    struct TokenConfig {
        address token;
        address feed;
        uint32 heartbeat;
    }

    struct Hop {
        Dex dex;
        address tokenIn;
        address tokenOut;
        bytes data;
    }

    struct Quote {
        bool ok;
        uint256 premium;
        uint256 gasUsed; // imprumut si schimburi, fara verificarile contractului principal
        uint256[] outs; // cat iese din fiecare schimb
        bytes reason;
    }

    struct Limits {
        uint256 maxSlippageBps;
        uint256 maxPriceDeviationBps;
        uint256 minProfit;
    }

    struct Execution {
        bool ok;
        uint256 profit;
        uint256 gasUsed;
        bytes reason;
    }

    /// @dev Un fond care consuma tot gasul nu trebuie sa strice si celelalte cotatii din acelasi apel.
    uint256 private constant QUOTE_GAS = 4_000_000;

    error Quoted(uint256 premium, uint256[] outs);
    error NotPool();
    error QuoteFailed();

    // ---------- cotatii exacte, pentru mai multe trasee si marimi deodata ----------

    /// @dev Imprumuta suma, face schimburile reale si anuleaza totul. Rezultatul calatoreste in eroarea Quoted.
    function quote(Network calldata n, Hop[][] calldata routes, address[] calldata assets, uint256[] calldata amounts)
        external
        returns (Quote[] memory out)
    {
        address[3] memory a = [
            IPoolAddressesProvider(n.addressesProvider).getPool(),
            address(new UniswapAdapter(n.uniswapRouter)),
            address(new CamelotAdapter(n.camelotV4Router, n.camelotV3Router, n.camelotV2Router))
        ];
        out = new Quote[](routes.length);
        for (uint256 i; i < routes.length; ++i) out[i] = _quote(a, routes[i], assets[i], amounts[i]);
    }

    function _quote(address[3] memory a, Hop[] calldata route, address asset, uint256 amount)
        private
        returns (Quote memory q)
    {
        bytes memory params = abi.encode(a[0], a[1], a[2], route);
        uint256 g = gasleft();
        try IAavePool(a[0]).flashLoanSimple{gas: QUOTE_GAS}(address(this), asset, amount, params, 0) {
            q.reason = abi.encodeWithSelector(QuoteFailed.selector);
        } catch (bytes memory reason) {
            q.gasUsed = g - gasleft();
            if (reason.length > 4 && bytes4(reason) == Quoted.selector) {
                (q.premium, q.outs) = abi.decode(_tail(reason), (uint256, uint256[]));
                q.ok = true;
            } else {
                q.reason = reason;
            }
        }
    }

    function executeOperation(address asset, uint256 amount, uint256 premium, address, bytes calldata params)
        external
        returns (bool)
    {
        (address pool, address uni, address cam, Hop[] memory hops) =
            abi.decode(params, (address, address, address, Hop[]));
        if (msg.sender != pool) revert NotPool();
        uint256[] memory outs = new uint256[](hops.length);
        uint256 current = amount;
        asset; // primul schimb pleaca mereu din tokenul imprumutat
        for (uint256 i; i < hops.length; ++i) {
            Hop memory h = hops[i];
            address adapter = h.dex == Dex.Uniswap ? uni : cam;
            uint256 before = IERC20(h.tokenOut).balanceOf(address(this));
            IERC20(h.tokenIn).safeTransfer(adapter, current);
            IDexAdapter(adapter).swap(
                IDexAdapter.SwapRequest(
                    h.tokenIn, h.tokenOut, current, 0, address(this), block.timestamp, h.data
                )
            );
            current = IERC20(h.tokenOut).balanceOf(address(this)) - before;
            outs[i] = current;
        }
        revert Quoted(premium, outs);
    }

    // ---------- executia completa, prin contractul adevarat ----------

    /// @dev Publica in memorie contractul principal, il configureaza ca in productie si ii cere arbitrajul.
    /// Adaptoarele din cerere sunt inlocuite cu cele publicate aici: adresa 1 = Uniswap, adresa 2 = Camelot.
    function simulate(
        Network calldata n,
        TokenConfig[] calldata tokens,
        Limits calldata limits,
        ArbitrageTypes.ArbitrageRequest memory r
    ) external returns (Execution memory e) {
        address uni = address(new UniswapAdapter(n.uniswapRouter));
        address cam = address(new CamelotAdapter(n.camelotV4Router, n.camelotV3Router, n.camelotV2Router));
        ZyPArbitrage z = new ZyPArbitrage(address(this), 0, n.addressesProvider, n.sequencerFeed, msg.sender);
        for (uint256 i; i < tokens.length; ++i) z.approveToken(tokens[i].token, tokens[i].feed, tokens[i].heartbeat);
        z.approveAdapter(uni, IDexAdapter(uni).routers());
        z.approveAdapter(cam, IDexAdapter(cam).routers());
        z.setMaxSlippage(limits.maxSlippageBps);
        z.setMaxPriceDeviation(limits.maxPriceDeviationBps);
        z.setAssetLimits(r.asset, r.amount, r.amount, limits.minProfit);
        z.grantRole(z.EXECUTOR_ROLE(), address(this));
        z.unpause();
        for (uint256 i; i < r.steps.length; ++i) {
            r.steps[i].adapter = r.steps[i].adapter == address(1) ? uni : cam;
        }
        uint256 g = gasleft();
        try z.execute(r) returns (uint256 profit) {
            e.ok = true;
            e.profit = profit;
        } catch (bytes memory reason) {
            e.reason = reason;
        }
        e.gasUsed = g - gasleft();
    }

    function _tail(bytes memory data) private pure returns (bytes memory out) {
        out = new bytes(data.length - 4);
        for (uint256 i; i < out.length; ++i) out[i] = data[i + 4];
    }
}
