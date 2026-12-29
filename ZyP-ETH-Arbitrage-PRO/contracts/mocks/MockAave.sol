// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IFlashLoanSimpleReceiver} from "../interfaces/IAaveV3.sol";

/// @dev Doar pentru teste: aceeasi ordine a pasilor ca in pool-ul Aave V3 (trimite, callback, ia inapoi suma + comision).
contract MockAavePool {
    using SafeERC20 for IERC20;

    enum Mode {
        Normal,
        NoCallback, // nu apeleaza callback-ul
        WrongInitiator, // pretinde ca altcineva a cerut imprumutul
        WrongAmount, // raporteaza alta suma
        PullLess, // ia mai putin decat i se cuvine
        PullMore, // incearca sa ia mai mult
        DoubleCallback // apeleaza callback-ul de doua ori
    }

    address public immutable ADDRESSES_PROVIDER;
    uint128 public FLASHLOAN_PREMIUM_TOTAL = 5;
    Mode public mode;

    error InsufficientLiquidity();
    error CallbackFailed();

    constructor(address provider) {
        ADDRESSES_PROVIDER = provider;
    }

    function setMode(Mode m) external {
        mode = m;
    }

    function setPremium(uint128 bps) external {
        FLASHLOAN_PREMIUM_TOTAL = bps;
    }

    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16) external {
        IERC20 token = IERC20(asset);
        if (token.balanceOf(address(this)) < amount) revert InsufficientLiquidity();
        uint256 premium = (amount * FLASHLOAN_PREMIUM_TOTAL + 5_000) / 10_000; // rotunjire ca in PercentageMath
        token.safeTransfer(receiver, amount);
        if (mode != Mode.NoCallback) {
            address initiator = mode == Mode.WrongInitiator ? address(0xBEEF) : msg.sender;
            uint256 reported = mode == Mode.WrongAmount ? amount + 1 : amount;
            _callback(receiver, asset, reported, premium, initiator, params);
            if (mode == Mode.DoubleCallback) _callback(receiver, asset, reported, premium, initiator, params);
        }
        uint256 due = amount + premium;
        if (mode == Mode.NoCallback) return;
        if (mode == Mode.PullLess) due -= 1;
        if (mode == Mode.PullMore) due += 1;
        token.safeTransferFrom(receiver, address(this), due);
    }

    function _callback(
        address receiver,
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) private {
        if (!IFlashLoanSimpleReceiver(receiver).executeOperation(asset, amount, premium, initiator, params)) {
            revert CallbackFailed();
        }
    }
}

contract MockAddressesProvider {
    address public getPool;

    function setPool(address pool) external {
        getPool = pool;
    }
}
