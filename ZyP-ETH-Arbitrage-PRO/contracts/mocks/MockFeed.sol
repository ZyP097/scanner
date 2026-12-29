// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Doar pentru teste: oracol cu raspuns ales de test.
contract MockFeed {
    uint8 public immutable decimals;
    string public description;
    int256 public answer;
    uint256 public startedAt;
    uint256 public updatedAt;

    constructor(uint8 decimals_, string memory description_, int256 answer_) {
        decimals = decimals_;
        description = description_;
        answer = answer_;
        startedAt = 1;
        updatedAt = block.timestamp;
    }

    function set(int256 answer_) external {
        answer = answer_;
        updatedAt = block.timestamp;
    }

    function setTimes(uint256 startedAt_, uint256 updatedAt_) external {
        (startedAt, updatedAt) = (startedAt_, updatedAt_);
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        return (1, answer, startedAt, updatedAt, 1);
    }
}
