// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {TokenRegistry} from "./TokenRegistry.sol";
import {IAggregatorV3} from "./interfaces/IAggregatorV3.sol";
import {OracleLib} from "./libraries/OracleLib.sol";

/// @notice Limitele aplicate chiar in contract. Sunt valabile si daca portofelul botului ajunge pe maini straine.
abstract contract RiskManager is TokenRegistry {
    struct AssetLimits {
        uint256 maxLoan; // imprumutul maxim intr-o tranzactie
        uint256 maxDailyVolume; // total imprumutat intr-o zi (UTC)
        uint256 minProfit; // profitul minim dupa comisionul Aave
    }

    uint256 internal constant BPS = 10_000;
    uint256 public constant SLIPPAGE_CAP_BPS = 200; // administratorul nu poate trece de 2%
    uint256 public constant PRICE_DEVIATION_CAP_BPS = 1_000;
    uint256 public constant SEQUENCER_GRACE = 1 hours;

    IAggregatorV3 public immutable SEQUENCER_FEED;

    uint256 public maxSlippageBps = 50; // 0,5%
    uint256 public maxPriceDeviationBps = 200; // cat poate fi un schimb de departe de pretul Chainlink

    mapping(address asset => AssetLimits) public assetLimits;
    mapping(address asset => mapping(uint256 day => uint256)) public dailyVolume;

    event AssetLimitsUpdated(address indexed asset, uint256 maxLoan, uint256 maxDailyVolume, uint256 minProfit);
    event MaxSlippageUpdated(uint256 bps);
    event MaxPriceDeviationUpdated(uint256 bps);

    error InvalidLimits();
    error AssetNotConfigured(address asset);
    error LoanTooLarge(uint256 amount, uint256 maxLoan);
    error DailyVolumeExceeded(uint256 requested, uint256 available);
    error MinProfitTooLow(uint256 minProfit, uint256 required);
    error SlippageTooHigh(uint256 quotedOut, uint256 minOut);
    error PriceDeviationTooHigh(address tokenIn, address tokenOut, uint256 valueIn, uint256 valueOut);

    constructor(address sequencerFeed) {
        if (sequencerFeed.code.length == 0) revert InvalidFeed(sequencerFeed);
        SEQUENCER_FEED = IAggregatorV3(sequencerFeed);
    }

    // ---------- administrare ----------

    function setAssetLimits(address asset, uint256 maxLoan, uint256 maxDailyVolume, uint256 minProfit)
        external
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (!isTokenApproved(asset)) revert TokenNotApproved(asset);
        if (maxLoan == 0 || maxDailyVolume < maxLoan || minProfit == 0) revert InvalidLimits();
        assetLimits[asset] = AssetLimits(maxLoan, maxDailyVolume, minProfit);
        emit AssetLimitsUpdated(asset, maxLoan, maxDailyVolume, minProfit);
    }

    /// @dev Opreste imprumuturile intr-un token fara sa il scoata din lista de tokenuri intermediare.
    function clearAssetLimits(address asset) external onlyRole(DEFAULT_ADMIN_ROLE) {
        delete assetLimits[asset];
        emit AssetLimitsUpdated(asset, 0, 0, 0);
    }

    function setMaxSlippage(uint256 bps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (bps > SLIPPAGE_CAP_BPS) revert InvalidLimits();
        maxSlippageBps = bps;
        emit MaxSlippageUpdated(bps);
    }

    function setMaxPriceDeviation(uint256 bps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (bps == 0 || bps > PRICE_DEVIATION_CAP_BPS) revert InvalidLimits();
        maxPriceDeviationBps = bps;
        emit MaxPriceDeviationUpdated(bps);
    }

    // ---------- citire ----------

    function remainingDailyVolume(address asset) public view returns (uint256) {
        uint256 cap = assetLimits[asset].maxDailyVolume;
        uint256 used = dailyVolume[asset][block.timestamp / 1 days];
        return used >= cap ? 0 : cap - used;
    }

    // ---------- verificari ----------

    function _checkAndRecordLoan(address asset, uint256 amount, uint256 minProfit) internal {
        AssetLimits memory l = assetLimits[asset];
        if (l.maxLoan == 0) revert AssetNotConfigured(asset);
        if (amount == 0 || amount > l.maxLoan) revert LoanTooLarge(amount, l.maxLoan);
        if (minProfit < l.minProfit) revert MinProfitTooLow(minProfit, l.minProfit);
        uint256 available = remainingDailyVolume(asset);
        if (amount > available) revert DailyVolumeExceeded(amount, available);
        dailyVolume[asset][block.timestamp / 1 days] += amount;
    }

    function _checkSlippage(uint256 quotedOut, uint256 minOut) internal view {
        if (minOut == 0 || minOut > quotedOut || minOut * BPS < quotedOut * (BPS - maxSlippageBps)) {
            revert SlippageTooHigh(quotedOut, minOut);
        }
    }

    function _requireSequencerUp() internal view {
        OracleLib.requireSequencerUp(SEQUENCER_FEED, SEQUENCER_GRACE);
    }

    function _usdPrice(address token) internal view returns (uint256) {
        TokenInfo memory t = tokenInfo(token);
        return OracleLib.price(t.feed, t.heartbeat, t.feedDecimals);
    }

    /// @dev Un schimb mult mai bun sau mult mai prost decat pretul Chainlink inseamna fond manipulat sau pret vechi.
    function _checkFairPrice(
        address tokenIn,
        uint256 amountIn,
        uint256 priceIn,
        address tokenOut,
        uint256 amountOut,
        uint256 priceOut
    ) internal view {
        uint256 valueIn = OracleLib.value(amountIn, tokenInfo(tokenIn).decimals, priceIn);
        uint256 valueOut = OracleLib.value(amountOut, tokenInfo(tokenOut).decimals, priceOut);
        uint256 max = maxPriceDeviationBps;
        if (valueOut * BPS < valueIn * (BPS - max) || valueOut * BPS > valueIn * (BPS + max)) {
            revert PriceDeviationTooHigh(tokenIn, tokenOut, valueIn, valueOut);
        }
    }
}
