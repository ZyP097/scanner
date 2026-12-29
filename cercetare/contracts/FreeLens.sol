// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {CamelotAdapter} from "../CamelotAdapter.sol";
import {UniswapAdapter} from "../UniswapAdapter.sol";
import {IAavePool} from "../interfaces/IAaveV3.sol";
import {IDexAdapter} from "../interfaces/IDexAdapter.sol";
import {FlashLoans, IBalancerV3Vault, IMorpho, IUniswapV4PoolManager} from "./FlashLoans.sol";
import {ZyPArbitrageFree} from "./ZyPArbitrageFree.sol";

interface IWETH {
    function deposit() external payable;
    function withdraw(uint256 amount) external;
}

interface IBalancerV2Vault {
    function flashLoan(address recipient, address[] memory tokens, uint256[] memory amounts, bytes memory userData)
        external;
}

interface IEulerVault {
    function flashLoan(uint256 amount, bytes calldata data) external;
}

interface IMidnight {
    function flashLoan(address[] calldata tokens, uint256[] calldata assets, address callback, bytes calldata data)
        external;
}

interface IDolomite {
    struct AccountInfo {
        address owner;
        uint256 number;
    }

    struct AssetAmount {
        bool sign;
        uint8 denomination;
        uint8 ref;
        uint256 value;
    }

    struct ActionArgs {
        uint8 actionType;
        uint256 accountId;
        AssetAmount amount;
        uint256 primaryMarketId;
        uint256 secondaryMarketId;
        address otherAddress;
        uint256 otherAccountId;
        bytes data;
    }

    function operate(AccountInfo[] calldata accounts, ActionArgs[] calldata actions) external;
}

/// @dev Uniswap V3 si Algebra (Camelot V3, V4) au aceeasi semnatura pentru swap; difera doar numele callback-ului.
interface ICLPool {
    function swap(address recipient, bool zeroForOne, int256 amount, uint160 limit, bytes calldata data)
        external
        returns (int256, int256);
}

/// @title Lens de cercetare
/// @notice NU se publica pe nicio retea. Ruleaza numai prin eth_call cu cod imprumutat, pe starea reala. Raspunde la doua
/// intrebari: cat costa imprumutul (comision si gas) la fiecare sursa si ce ar fi dat contractul intreg cu o sursa fara comision.
contract FreeLens {
    using SafeERC20 for IERC20;

    // 0 Aave V3, 1 Morpho, 2 Balancer V3, 3 Balancer V2, 4 Uniswap V4 (token), 5 Uniswap V4 (ETH nativ -> WETH),
    // 6 Euler V2, 7 Dolomite, 8 Morpho Midnight, 9 flash swap: primul fond din traseu trimite inainte sa fie platit
    struct Hop {
        uint8 dex; // 0 Uniswap, 1 Camelot
        address tokenIn;
        address tokenOut;
        bytes data;
    }

    struct Ctx {
        uint8 kind;
        address target;
        uint256 extra; // Dolomite: numarul pietei; flash swap: 1 = zeroForOne
        address asset;
        uint256 amount;
        address uni;
        address cam;
        Hop[] hops;
    }

    struct Probe {
        bool ok;
        uint256 gasUsed;
        uint256 before;
        uint256 afterwards;
        uint256 out; // cat a iesit din ultimul schimb
        bytes reason;
    }

    struct Network {
        address addressesProvider;
        address sequencerFeed;
        address uniswapRouter;
        address camelotV4Router;
        address camelotV3Router;
        address camelotV2Router;
        address morpho;
        address balancerV3;
        address uniswapV4;
    }

    struct TokenConfig {
        address token;
        address feed;
        uint32 heartbeat;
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

    address private constant WETH = 0x82aF49447D8a07e3bd95BD0d56f35241523fBab1;
    bytes32 private constant OUT = keccak256("lens.out");

    error NotSelf();

    receive() external payable {}

    // ---------- costul imprumutului ----------

    /// @dev Imprumuta, face schimburile (daca sunt), ramboursa de-adevaratelea. "cushion" sunt WETH proprii, din ETH dat
    /// numai pentru acest apel, ca sa putem plati comisionul Aave si pierderea unui traseu neprofitabil.
    function probe(Ctx calldata input, address uniswapRouter, address[3] calldata camelot, uint256 cushion)
        external
        returns (Probe memory p)
    {
        Ctx memory c = input;
        if (cushion != 0) IWETH(WETH).deposit{value: cushion}();
        if (c.hops.length != 0) {
            c.uni = address(new UniswapAdapter(uniswapRouter));
            c.cam = address(new CamelotAdapter(camelot[0], camelot[1], camelot[2]));
        }
        p.before = IERC20(c.asset).balanceOf(address(this));
        try this.run(c) returns (uint256 used, uint256 out) {
            (p.ok, p.gasUsed, p.out) = (true, used, out);
        } catch (bytes memory reason) {
            p.reason = reason;
        }
        p.afterwards = IERC20(c.asset).balanceOf(address(this));
    }

    function run(Ctx calldata input) external returns (uint256 used, uint256 out) {
        if (msg.sender != address(this)) revert NotSelf();
        Ctx memory c = input;
        bytes memory data = abi.encode(c);
        uint256 g = gasleft();
        _loan(c, data);
        used = g - gasleft();
        bytes32 slot = OUT;
        assembly {
            out := tload(slot)
        }
    }

    function _loan(Ctx memory c, bytes memory data) private {
        if (c.kind == 0) {
            IAavePool(c.target).flashLoanSimple(address(this), c.asset, c.amount, data, 0);
        } else if (c.kind == 1) {
            IMorpho(c.target).flashLoan(c.asset, c.amount, data);
        } else if (c.kind == 2) {
            IBalancerV3Vault(c.target).unlock(abi.encodeCall(this.onBalancerV3, (data)));
        } else if (c.kind == 3) {
            (address[] memory tokens, uint256[] memory amounts) = _single(c);
            IBalancerV2Vault(c.target).flashLoan(address(this), tokens, amounts, data);
        } else if (c.kind == 4 || c.kind == 5) {
            IUniswapV4PoolManager(c.target).unlock(data);
        } else if (c.kind == 6) {
            IEulerVault(c.target).flashLoan(c.amount, data);
        } else if (c.kind == 7) {
            _dolomite(c, data);
        } else if (c.kind == 8) {
            (address[] memory tokens, uint256[] memory amounts) = _single(c);
            IMidnight(c.target).flashLoan(tokens, amounts, address(this), data);
        } else {
            ICLPool(c.target).swap(
                address(this),
                c.extra == 1,
                int256(c.amount),
                c.extra == 1 ? 4295128740 : 1461446703485210103287273052203988822378723970341,
                data
            );
        }
    }

    function _single(Ctx memory c) private pure returns (address[] memory tokens, uint256[] memory amounts) {
        (tokens, amounts) = (new address[](1), new uint256[](1));
        (tokens[0], amounts[0]) = (c.asset, c.amount);
    }

    function _dolomite(Ctx memory c, bytes memory data) private {
        IDolomite.AccountInfo[] memory accounts = new IDolomite.AccountInfo[](1);
        accounts[0] = IDolomite.AccountInfo(address(this), 0);
        IDolomite.ActionArgs[] memory a = new IDolomite.ActionArgs[](3);
        a[0].actionType = 1; // retragere
        a[0].amount = IDolomite.AssetAmount(false, 0, 0, c.amount);
        a[0].primaryMarketId = c.extra;
        a[0].otherAddress = address(this);
        a[1].actionType = 8; // apel
        a[1].otherAddress = address(this);
        a[1].data = data;
        a[2].actionType = 0; // depunere pana la sold zero
        a[2].amount = IDolomite.AssetAmount(true, 0, 1, 0);
        a[2].primaryMarketId = c.extra;
        a[2].otherAddress = address(this);
        IDolomite(c.target).operate(accounts, a);
    }

    /// @dev Schimburile, exact ca in contractul principal: tokenurile pleaca la adaptor, suma primita se masoara in sold.
    function _body(Ctx memory c, uint256 from, uint256 current) private {
        for (uint256 i = from; i < c.hops.length; ++i) {
            Hop memory h = c.hops[i];
            address adapter = h.dex == 0 ? c.uni : c.cam;
            uint256 before = IERC20(h.tokenOut).balanceOf(address(this));
            IERC20(h.tokenIn).safeTransfer(adapter, current);
            IDexAdapter(adapter).swap(
                IDexAdapter.SwapRequest(
                    h.tokenIn, h.tokenOut, current, 0, address(this), block.timestamp, h.data
                )
            );
            current = IERC20(h.tokenOut).balanceOf(address(this)) - before;
        }
        bytes32 slot = OUT;
        assembly {
            tstore(slot, current)
        }
    }

    function executeOperation(address asset, uint256 amount, uint256 premium, address, bytes calldata data)
        external
        returns (bool)
    {
        _body(abi.decode(data, (Ctx)), 0, amount);
        IERC20(asset).forceApprove(msg.sender, amount + premium);
        return true;
    }

    function onMorphoFlashLoan(uint256 amount, bytes calldata data) external {
        Ctx memory c = abi.decode(data, (Ctx));
        _body(c, 0, amount);
        IERC20(c.asset).forceApprove(msg.sender, amount);
    }

    function onBalancerV3(bytes calldata data) external {
        Ctx memory c = abi.decode(data, (Ctx));
        IBalancerV3Vault(msg.sender).sendTo(IERC20(c.asset), address(this), c.amount);
        _body(c, 0, c.amount);
        IERC20(c.asset).safeTransfer(msg.sender, c.amount);
        IBalancerV3Vault(msg.sender).settle(IERC20(c.asset), c.amount);
    }

    function receiveFlashLoan(address[] calldata, uint256[] calldata, uint256[] calldata fees, bytes calldata data)
        external
    {
        Ctx memory c = abi.decode(data, (Ctx));
        _body(c, 0, c.amount);
        IERC20(c.asset).safeTransfer(msg.sender, c.amount + fees[0]);
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        Ctx memory c = abi.decode(data, (Ctx));
        IUniswapV4PoolManager m = IUniswapV4PoolManager(msg.sender);
        if (c.kind == 5) {
            m.take(address(0), address(this), c.amount);
            IWETH(WETH).deposit{value: c.amount}();
            _body(c, 0, c.amount);
            IWETH(WETH).withdraw(c.amount);
            m.settle{value: c.amount}();
        } else {
            m.take(c.asset, address(this), c.amount);
            _body(c, 0, c.amount);
            m.sync(c.asset);
            IERC20(c.asset).safeTransfer(msg.sender, c.amount);
            m.settle();
        }
        return "";
    }

    /// @dev Euler V2 trimite numai datele noastre; Morpho Midnight are o functie cu acelasi nume si alti parametri.
    function onFlashLoan(bytes calldata data) external {
        Ctx memory c = abi.decode(data, (Ctx));
        _body(c, 0, c.amount);
        IERC20(c.asset).safeTransfer(msg.sender, c.amount);
    }

    function onFlashLoan(address, address[] calldata, uint256[] calldata, bytes calldata data)
        external
        returns (bytes32)
    {
        Ctx memory c = abi.decode(data, (Ctx));
        _body(c, 0, c.amount);
        IERC20(c.asset).forceApprove(msg.sender, c.amount);
        return keccak256("morpho.midnight.callbackSuccess");
    }

    function callFunction(address, IDolomite.AccountInfo calldata, bytes calldata data) external {
        Ctx memory c = abi.decode(data, (Ctx));
        _body(c, 0, c.amount);
        IERC20(c.asset).forceApprove(msg.sender, c.amount + 2); // rotunjirea Dolomite poate cere 1 wei in plus
    }

    function uniswapV3SwapCallback(int256 d0, int256 d1, bytes calldata data) external {
        _flashSwap(d0, d1, data);
    }

    function algebraSwapCallback(int256 d0, int256 d1, bytes calldata data) external {
        _flashSwap(d0, d1, data);
    }

    /// @dev Fondul ne-a trimis deja tokenul cumparat; facem restul traseului si abia apoi il platim.
    function _flashSwap(int256 d0, int256 d1, bytes calldata data) private {
        Ctx memory c = abi.decode(data, (Ctx));
        (uint256 owed, uint256 got) = d0 > 0 ? (uint256(d0), uint256(-d1)) : (uint256(d1), uint256(-d0));
        _body(c, 1, got);
        IERC20(c.asset).safeTransfer(msg.sender, owed);
    }

    // ---------- contractul intreg, cu imprumutatorul ales ----------

    /// @dev Ca SimulationLens.simulate: publica prototipul in memorie, il configureaza ca in productie si ii cere arbitrajul.
    function simulate(
        Network calldata n,
        TokenConfig[] calldata tokens,
        Limits calldata limits,
        ZyPArbitrageFree.Request memory r
    ) external returns (Execution memory e) {
        address uni = address(new UniswapAdapter(n.uniswapRouter));
        address cam = address(new CamelotAdapter(n.camelotV4Router, n.camelotV3Router, n.camelotV2Router));
        ZyPArbitrageFree z = new ZyPArbitrageFree(
            address(this),
            0,
            FlashLoans.Lenders(n.addressesProvider, n.morpho, n.balancerV3, n.uniswapV4),
            n.sequencerFeed,
            msg.sender
        );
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
}
