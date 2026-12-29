// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {AaveFlashLoan} from "./AaveFlashLoan.sol";
import {EmergencyController} from "./EmergencyController.sol";
import {RiskManager} from "./RiskManager.sol";
import {RouterRegistry} from "./RouterRegistry.sol";
import {ZyPAccess} from "./ZyPAccess.sol";
import {IDexAdapter} from "./interfaces/IDexAdapter.sol";
import {IPoolPrice} from "./interfaces/IPoolPrice.sol";
import {ArbitrageTypes} from "./libraries/ArbitrageTypes.sol";

/// @title ZyP ETH Arbitrage PRO
/// @notice Imprumuta de la Aave V3, trece prin doua sau mai multe schimburi aprobate si ramboursa in aceeasi tranzactie.
/// Daca la final nu ramane cel putin profitul minim, totul se anuleaza: nu se poate pierde din suma imprumutata, doar gasul.
/// @dev Fara proxy: contractul nu poate fi modificat. O versiune noua inseamna un contract nou (vezi docs/UPGRADE-POLICY.md).
contract ZyPArbitrage is AaveFlashLoan, RiskManager, RouterRegistry, EmergencyController, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    struct AssetStats {
        uint256 executions;
        uint256 volume;
        uint256 premiums;
        uint256 profit; // dupa comisionul Aave, inainte de gas
    }

    uint256 public constant ARBITRUM_ONE = 42_161;
    uint256 public constant MAX_STEPS = 5;
    uint256 public constant MAX_DEADLINE_WINDOW = 10 minutes;

    address public profitRecipient;
    mapping(bytes32 opportunityId => bool) public executed;
    mapping(address asset => AssetStats) public stats;

    event SwapExecuted(
        bytes32 indexed opportunityId,
        uint256 indexed step,
        address indexed adapter,
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 amountOut
    );
    event ArbitrageExecuted(
        bytes32 indexed opportunityId,
        address indexed asset,
        uint256 amount,
        uint256 premium,
        uint256 profit,
        address recipient
    );
    event ProfitRecipientUpdated(address indexed recipient);

    error WrongNetwork(uint256 chainId);
    error DeadlineExpired(uint256 deadline);
    error DeadlineTooFar(uint256 deadline);
    error DuplicateOpportunity(bytes32 opportunityId);
    error InvalidRoute();
    error OpportunityGone(address pool, uint256 value);
    error SlippageExceeded(uint256 step, uint256 received, uint256 minOut);
    error InsufficientProfit(uint256 received, uint256 required);
    error ProfitMismatch(uint256 profit, uint256 minProfit);

    constructor(
        address admin,
        uint48 adminDelay,
        address addressesProvider,
        address sequencerFeed,
        address profitRecipient_
    ) ZyPAccess(adminDelay, admin) AaveFlashLoan(addressesProvider) RiskManager(sequencerFeed) {
        _requireArbitrum();
        _setProfitRecipient(profitRecipient_);
    }

    /// @notice Singura cale prin care se misca bani. Profitul pleaca mereu la profitRecipient, ales de administrator.
    function execute(ArbitrageTypes.ArbitrageRequest calldata r)
        external
        onlyRole(EXECUTOR_ROLE)
        whenNotPaused
        nonReentrant
        returns (uint256 profit)
    {
        _requireArbitrum();
        if (block.timestamp > r.deadline) revert DeadlineExpired(r.deadline);
        if (r.deadline > block.timestamp + MAX_DEADLINE_WINDOW) revert DeadlineTooFar(r.deadline);
        if (r.opportunityId == 0 || executed[r.opportunityId]) revert DuplicateOpportunity(r.opportunityId);
        _checkGuards(r.guards);
        executed[r.opportunityId] = true;
        _checkRoute(r);
        _requireSequencerUp();
        _checkAndRecordLoan(r.asset, r.amount, r.minProfit);

        IERC20 asset = IERC20(r.asset);
        uint256 balanceBefore = asset.balanceOf(address(this));
        uint256 premium = _borrow(r.asset, r.amount, abi.encode(r));
        profit = asset.balanceOf(address(this)) - balanceBefore; // masurat in sold, nu calculat
        if (profit < r.minProfit) revert ProfitMismatch(profit, r.minProfit);

        AssetStats storage s = stats[r.asset];
        s.executions += 1;
        s.volume += r.amount;
        s.premiums += premium;
        s.profit += profit;

        address recipient = profitRecipient;
        emit ArbitrageExecuted(r.opportunityId, r.asset, r.amount, premium, profit, recipient);
        asset.safeTransfer(recipient, profit);
    }

    function setProfitRecipient(address recipient) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _setProfitRecipient(recipient);
    }

    // ---------- intern ----------

    function _onFlashLoan(address asset, uint256 amount, uint256 premium, bytes calldata params) internal override {
        ArbitrageTypes.ArbitrageRequest memory r = abi.decode(params, (ArbitrageTypes.ArbitrageRequest));
        uint256 current = amount;
        uint256 priceIn = _usdPrice(asset);
        for (uint256 i; i < r.steps.length; ++i) {
            ArbitrageTypes.SwapStep memory s = r.steps[i];
            uint256 received = _swap(s, current, r.deadline);
            if (received < s.minOut) revert SlippageExceeded(i, received, s.minOut);
            uint256 priceOut = _usdPrice(s.tokenOut);
            _checkFairPrice(s.tokenIn, current, priceIn, s.tokenOut, received, priceOut);
            emit SwapExecuted(r.opportunityId, i, s.adapter, s.tokenIn, s.tokenOut, current, received);
            current = received;
            priceIn = priceOut;
        }
        uint256 required = amount + premium + r.minProfit;
        if (current < required) revert InsufficientProfit(current, required);
    }

    /// @dev Tokenurile sunt trimise adaptorului; suma primita este masurata in soldul nostru, nu crezuta pe cuvant.
    function _swap(ArbitrageTypes.SwapStep memory s, uint256 amountIn, uint256 deadline)
        private
        returns (uint256 received)
    {
        IERC20 tokenOut = IERC20(s.tokenOut);
        uint256 balanceBefore = tokenOut.balanceOf(address(this));
        IERC20(s.tokenIn).safeTransfer(s.adapter, amountIn);
        IDexAdapter(s.adapter).swap(
            IDexAdapter.SwapRequest({
                tokenIn: s.tokenIn,
                tokenOut: s.tokenOut,
                amountIn: amountIn,
                minAmountOut: s.minOut,
                recipient: address(this),
                deadline: deadline,
                data: s.data
            })
        );
        received = tokenOut.balanceOf(address(this)) - balanceBefore;
    }

    /// @dev Iesire ieftina cand altcineva a luat deja oportunitatea. Pe Arbitrum One ordinea tranzactiilor se liciteaza, iar oferta se plateste
    /// pe tot gasul consumat, si cand tranzactia se anuleaza: aici se opreste inainte de imprumut si de schimburi. Adresele vin de la executor
    /// si sunt doar citite, deci cel mult anuleaza tranzactia. Nu inlocuieste nicio verificare de dupa schimburi.
    function _checkGuards(ArbitrageTypes.Guard[] calldata guards) private view {
        if (guards.length > MAX_STEPS) revert InvalidRoute();
        for (uint256 i; i < guards.length; ++i) {
            ArbitrageTypes.Guard calldata g = guards[i];
            IPoolPrice pool = IPoolPrice(g.pool);
            uint256 value = g.kind == ArbitrageTypes.PoolKind.UniswapV3
                ? pool.slot0()
                : g.kind == ArbitrageTypes.PoolKind.Algebra ? pool.globalState() : pool.getReserves();
            if (value < g.min || value > g.max) revert OpportunityGone(g.pool, value);
        }
    }

    function _checkRoute(ArbitrageTypes.ArbitrageRequest calldata r) private view {
        uint256 n = r.steps.length;
        if (n < 2 || n > MAX_STEPS) revert InvalidRoute();
        address current = r.asset;
        for (uint256 i; i < n; ++i) {
            ArbitrageTypes.SwapStep calldata s = r.steps[i];
            if (s.tokenIn != current || s.tokenOut == s.tokenIn) revert InvalidRoute();
            if (!isTokenApproved(s.tokenIn)) revert TokenNotApproved(s.tokenIn);
            if (!isTokenApproved(s.tokenOut)) revert TokenNotApproved(s.tokenOut);
            if (!isAdapterApproved(s.adapter)) revert AdapterNotApproved(s.adapter);
            _checkSlippage(s.quotedOut, s.minOut);
            current = s.tokenOut;
        }
        if (current != r.asset) revert InvalidRoute();
    }

    function _setProfitRecipient(address recipient) private {
        if (recipient == address(0) || recipient == address(this)) revert ZeroAddress();
        profitRecipient = recipient;
        emit ProfitRecipientUpdated(recipient);
    }

    function _requireArbitrum() private view {
        if (block.chainid != ARBITRUM_ONE) revert WrongNetwork(block.chainid);
    }
}
