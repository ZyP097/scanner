// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {ZyPAccess} from "./ZyPAccess.sol";
import {IAggregatorV3} from "./interfaces/IAggregatorV3.sol";

/// @notice Lista tokenurilor aprobate. Fiecare token are obligatoriu un oracol Chainlink, folosit la verificarea pretului.
abstract contract TokenRegistry is ZyPAccess {
    using EnumerableSet for EnumerableSet.AddressSet;

    struct TokenInfo {
        IAggregatorV3 feed;
        uint32 heartbeat; // cat de vechi poate fi pretul, in secunde
        uint8 decimals;
        uint8 feedDecimals;
    }

    EnumerableSet.AddressSet private _tokens;
    mapping(address token => TokenInfo) private _tokenInfo;

    event TokenApproved(address indexed token, address indexed feed, uint32 heartbeat);
    event TokenRevoked(address indexed token);

    error TokenNotApproved(address token);
    error InvalidToken(address token);
    error InvalidFeed(address feed);

    function approveToken(address token, address feed, uint32 heartbeat) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (token.code.length == 0) revert InvalidToken(token);
        if (feed.code.length == 0 || heartbeat == 0) revert InvalidFeed(feed);
        uint8 decimals = IERC20Metadata(token).decimals();
        uint8 feedDecimals = IAggregatorV3(feed).decimals();
        if (decimals == 0 || decimals > 18) revert InvalidToken(token);
        if (feedDecimals > 18) revert InvalidFeed(feed);
        _tokens.add(token);
        _tokenInfo[token] = TokenInfo(IAggregatorV3(feed), heartbeat, decimals, feedDecimals);
        emit TokenApproved(token, feed, heartbeat);
    }

    function revokeToken(address token) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (!_tokens.remove(token)) revert TokenNotApproved(token);
        delete _tokenInfo[token];
        emit TokenRevoked(token);
    }

    function isTokenApproved(address token) public view returns (bool) {
        return _tokens.contains(token);
    }

    function approvedTokens() external view returns (address[] memory) {
        return _tokens.values();
    }

    function tokenInfo(address token) public view returns (TokenInfo memory) {
        if (!_tokens.contains(token)) revert TokenNotApproved(token);
        return _tokenInfo[token];
    }
}
