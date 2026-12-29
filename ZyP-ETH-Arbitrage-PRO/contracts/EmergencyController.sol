// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ZyPAccess} from "./ZyPAccess.sol";

/// @notice Oprire si retragere de urgenta. Contractul porneste oprit: administratorul il deschide explicit.
abstract contract EmergencyController is ZyPAccess, Pausable {
    using SafeERC20 for IERC20;

    event EmergencyWithdrawal(address indexed token, address indexed to, uint256 amount);

    error NotGuardian(address caller);
    error NativeTransferFailed();

    constructor() {
        _pause();
    }

    /// @dev Poate opri si gardianul, si administratorul. Poate reporni doar administratorul.
    function pause() external {
        if (!hasRole(GUARDIAN_ROLE, msg.sender) && !hasRole(DEFAULT_ADMIN_ROLE, msg.sender)) {
            revert NotGuardian(msg.sender);
        }
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    function emergencyWithdraw(address token, address to, uint256 amount)
        external
        whenPaused
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (to == address(0)) revert ZeroAddress();
        emit EmergencyWithdrawal(token, to, amount);
        IERC20(token).safeTransfer(to, amount);
    }

    /// @dev Contractul nu primeste ETH in mod normal; functia exista doar pentru ETH trimis fortat.
    function emergencyWithdrawNative(address payable to, uint256 amount)
        external
        whenPaused
        onlyRole(DEFAULT_ADMIN_ROLE)
    {
        if (to == address(0)) revert ZeroAddress();
        emit EmergencyWithdrawal(address(0), to, amount);
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert NativeTransferFailed();
    }
}
