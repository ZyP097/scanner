// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {TransientSlot} from "@openzeppelin/contracts/utils/TransientSlot.sol";
import {IAavePool, IFlashLoanSimpleReceiver, IPoolAddressesProvider} from "./interfaces/IAaveV3.sol";

/// @notice Imprumutul Aave V3. Callback-ul este acceptat numai de la pool, numai pentru imprumutul cerut de noi
/// in aceeasi tranzactie si numai cu exact aceiasi parametri.
abstract contract AaveFlashLoan is IFlashLoanSimpleReceiver {
    using SafeERC20 for IERC20;
    using TransientSlot for *;

    // keccak256("zyp.arbitrage.active-loan") si keccak256("zyp.arbitrage.premium"), in memorie tranzitorie
    bytes32 private constant ACTIVE_LOAN = 0x9246114c7eb50ef7d34224738a42e0993636e9a2151c212c3a75b2e61ab89e26;
    bytes32 private constant PREMIUM = 0x7e907f4bd08660a30ea005f172e757715388fdddbacc43b80f58d227e6927c97;

    IPoolAddressesProvider public immutable ADDRESSES_PROVIDER;
    IAavePool public immutable POOL;

    error CallerNotPool(address caller);
    error InitiatorNotSelf(address initiator);
    error UnexpectedLoan();
    error LoanNotExecuted();
    error LoanNotRepaid(uint256 allowanceLeft);
    error InvalidAddressesProvider();

    constructor(address addressesProvider) {
        if (addressesProvider.code.length == 0) revert InvalidAddressesProvider();
        address pool = IPoolAddressesProvider(addressesProvider).getPool();
        if (pool.code.length == 0) revert InvalidAddressesProvider();
        ADDRESSES_PROVIDER = IPoolAddressesProvider(addressesProvider);
        POOL = IAavePool(pool);
    }

    /// @dev Comisionul pentru o suma, in puncte de baza, asa cum il publica pool-ul.
    function flashLoanPremiumBps() external view returns (uint256) {
        return POOL.FLASHLOAN_PREMIUM_TOTAL();
    }

    function _borrow(address asset, uint256 amount, bytes memory params) internal returns (uint256 premium) {
        ACTIVE_LOAN.asBytes32().tstore(keccak256(abi.encode(asset, amount, params)));
        POOL.flashLoanSimple(address(this), asset, amount, params, 0);
        if (ACTIVE_LOAN.asBytes32().tload() != 0) revert LoanNotExecuted(); // callback-ul nu a rulat
        uint256 left = IERC20(asset).allowance(address(this), address(POOL));
        if (left != 0) revert LoanNotRepaid(left); // pool-ul ia exact suma plus comisionul
        premium = PREMIUM.asUint256().tload();
    }

    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        if (msg.sender != address(POOL)) revert CallerNotPool(msg.sender);
        if (initiator != address(this)) revert InitiatorNotSelf(initiator);
        bytes32 active = ACTIVE_LOAN.asBytes32().tload();
        if (active == 0 || active != keccak256(abi.encode(asset, amount, params))) revert UnexpectedLoan();
        ACTIVE_LOAN.asBytes32().tstore(0);
        PREMIUM.asUint256().tstore(premium);

        _onFlashLoan(asset, amount, premium, params);

        IERC20(asset).forceApprove(address(POOL), amount + premium);
        return true;
    }

    /// @dev Trebuie sa lase in contract cel putin suma imprumutata plus comisionul, altfel sa anuleze tranzactia.
    function _onFlashLoan(address asset, uint256 amount, uint256 premium, bytes calldata params) internal virtual;
}
