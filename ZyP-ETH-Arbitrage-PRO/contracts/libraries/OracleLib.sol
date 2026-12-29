// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IAggregatorV3} from "../interfaces/IAggregatorV3.sol";

/// @notice Citire prudenta a oracolelor Chainlink pe un L2.
library OracleLib {
    error StalePrice(address feed, uint256 updatedAt);
    error InvalidPrice(address feed, int256 answer);
    error SequencerDown();
    error SequencerGracePeriod(uint256 backSince);

    /// @dev Pretul in USD cu 18 zecimale. Un raspuns vechi sau negativ anuleaza tranzactia.
    function price(IAggregatorV3 feed, uint256 heartbeat, uint8 feedDecimals) internal view returns (uint256) {
        (, int256 answer,, uint256 updatedAt,) = feed.latestRoundData();
        if (answer <= 0) revert InvalidPrice(address(feed), answer);
        if (updatedAt == 0 || block.timestamp > updatedAt + heartbeat) revert StalePrice(address(feed), updatedAt);
        return uint256(answer) * 10 ** (18 - feedDecimals);
    }

    /// @dev Dupa o cadere a sequencerului Arbitrum preturile pot fi vechi: asteptam o perioada de siguranta.
    function requireSequencerUp(IAggregatorV3 sequencerFeed, uint256 grace) internal view {
        (, int256 answer, uint256 startedAt,,) = sequencerFeed.latestRoundData();
        if (answer != 0) revert SequencerDown();
        if (startedAt == 0 || block.timestamp - startedAt < grace) revert SequencerGracePeriod(startedAt);
    }

    /// @dev Valoarea in USD (18 zecimale) a unei sume de token.
    function value(uint256 amount, uint8 tokenDecimals, uint256 usdPrice) internal pure returns (uint256) {
        return Math.mulDiv(amount, usdPrice, 10 ** tokenDecimals);
    }
}
