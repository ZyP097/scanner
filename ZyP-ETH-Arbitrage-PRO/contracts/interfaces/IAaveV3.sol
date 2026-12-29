// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Registrul oficial Aave V3. Din el aflam adresa pool-ului, ca sa nu poata fi configurata gresit.
interface IPoolAddressesProvider {
    function getPool() external view returns (address);
}

interface IAavePool {
    function ADDRESSES_PROVIDER() external view returns (IPoolAddressesProvider);

    /// @dev Comisionul total de flash loan, in puncte de baza (5 = 0,05%).
    function FLASHLOAN_PREMIUM_TOTAL() external view returns (uint128);

    function flashLoanSimple(
        address receiverAddress,
        address asset,
        uint256 amount,
        bytes calldata params,
        uint16 referralCode
    ) external;
}

interface IFlashLoanSimpleReceiver {
    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external returns (bool);
}
