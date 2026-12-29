// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {
    AccessControlDefaultAdminRules
} from "@openzeppelin/contracts/access/extensions/AccessControlDefaultAdminRules.sol";

/// @notice Rolurile sistemului.
/// - administratorul (de preferat un portofel multisig) configureaza si retrage; se schimba in doi pasi, cu intarziere;
/// - executorul (portofelul botului) poate doar sa ceara un arbitraj, in limitele fixate de administrator;
/// - gardianul poate doar sa opreasca sistemul.
abstract contract ZyPAccess is AccessControlDefaultAdminRules {
    bytes32 public constant EXECUTOR_ROLE = keccak256("ZYP_EXECUTOR_ROLE");
    bytes32 public constant GUARDIAN_ROLE = keccak256("ZYP_GUARDIAN_ROLE");

    error ZeroAddress();

    constructor(uint48 adminDelay, address admin) AccessControlDefaultAdminRules(adminDelay, admin) {}
}
