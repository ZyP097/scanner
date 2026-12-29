// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EnumerableSet} from "@openzeppelin/contracts/utils/structs/EnumerableSet.sol";
import {ZyPAccess} from "./ZyPAccess.sol";
import {IDexAdapter} from "./interfaces/IDexAdapter.sol";

/// @notice Lista adaptoarelor aprobate si, prin ele, a routerelor care pot fi apelate.
/// La aprobare administratorul confirma routerele asteptate, iar codul adaptorului este fixat prin codehash.
abstract contract RouterRegistry is ZyPAccess {
    using EnumerableSet for EnumerableSet.AddressSet;

    EnumerableSet.AddressSet private _adapters;
    mapping(address adapter => bytes32) public adapterCodehash;

    event AdapterApproved(address indexed adapter, string dexName, address[] routers, bytes32 codehash);
    event AdapterRevoked(address indexed adapter);

    error AdapterNotApproved(address adapter);
    error InvalidAdapter(address adapter);
    error RouterMismatch(address adapter);

    function approveAdapter(address adapter, address[] calldata expectedRouters) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (adapter.code.length == 0 || expectedRouters.length == 0) revert InvalidAdapter(adapter);
        address[] memory actual = IDexAdapter(adapter).routers();
        if (keccak256(abi.encode(actual)) != keccak256(abi.encode(expectedRouters))) revert RouterMismatch(adapter);
        for (uint256 i; i < actual.length; ++i) {
            if (actual[i].code.length == 0) revert RouterMismatch(adapter);
        }
        _adapters.add(adapter);
        adapterCodehash[adapter] = adapter.codehash;
        emit AdapterApproved(adapter, IDexAdapter(adapter).dexName(), actual, adapter.codehash);
    }

    function revokeAdapter(address adapter) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (!_adapters.remove(adapter)) revert AdapterNotApproved(adapter);
        delete adapterCodehash[adapter];
        emit AdapterRevoked(adapter);
    }

    function isAdapterApproved(address adapter) public view returns (bool) {
        return _adapters.contains(adapter) && adapterCodehash[adapter] == adapter.codehash;
    }

    function approvedAdapters() external view returns (address[] memory) {
        return _adapters.values();
    }
}
