// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface IMorphoCallback {
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external;
}

interface IV4Callback {
    function unlockCallback(bytes calldata data) external returns (bytes memory);
}

/// @dev Doar pentru teste: aceeasi ordine a pasilor ca Morpho.flashLoan (trimite, callback, ia inapoi exact suma).
contract MockMorpho {
    using SafeERC20 for IERC20;

    uint256 public mode; // 0 normal, 1 fara callback, 2 raporteaza alta suma, 3 callback de doua ori, 4 ia cu 1 wei mai mult

    function setMode(uint256 m) external {
        mode = m;
    }

    function flashLoan(address token, uint256 assets, bytes calldata data) external {
        require(assets != 0);
        IERC20(token).safeTransfer(msg.sender, assets);
        if (mode != 1) IMorphoCallback(msg.sender).onMorphoFlashLoan(mode == 2 ? assets + 1 : assets, data);
        if (mode == 3) IMorphoCallback(msg.sender).onMorphoFlashLoan(assets, data);
        if (mode != 1) IERC20(token).safeTransferFrom(msg.sender, address(this), mode == 4 ? assets + 1 : assets);
    }
}

/// @dev Doar pentru teste: contabilitatea Vault-ului Balancer V3 pentru unlock, sendTo si settle.
contract MockBalancerV3 {
    using SafeERC20 for IERC20;

    mapping(address => uint256) public reservesOf;
    mapping(address => int256) public delta;
    uint256 public open; // cate tokenuri nu sunt decontate
    bool public unlocked;
    uint256 public mode; // 1 nu apeleaza inapoi

    error BalanceNotSettled();
    error VaultIsNotUnlocked();

    function setMode(uint256 m) external {
        mode = m;
    }

    function fund(address token) external {
        reservesOf[token] = IERC20(token).balanceOf(address(this));
    }

    function unlock(bytes calldata data) external returns (bytes memory result) {
        bool before = unlocked;
        unlocked = true;
        if (mode != 1) {
            bool ok;
            (ok, result) = msg.sender.call(data);
            if (!ok) {
                assembly {
                    revert(add(result, 32), mload(result))
                }
            }
        }
        if (!before) {
            if (open != 0) revert BalanceNotSettled();
            unlocked = false;
        }
    }

    function _account(address token, int256 d) private {
        if (d == 0) return;
        int256 was = delta[token];
        delta[token] = was + d;
        if (was == 0) ++open;
        else if (was + d == 0) --open;
    }

    function sendTo(IERC20 token, address to, uint256 amount) external {
        if (!unlocked) revert VaultIsNotUnlocked();
        _account(address(token), int256(amount));
        reservesOf[address(token)] -= amount;
        token.safeTransfer(to, amount);
    }

    function settle(IERC20 token, uint256 hint) external returns (uint256 credit) {
        if (!unlocked) revert VaultIsNotUnlocked();
        uint256 now_ = token.balanceOf(address(this));
        credit = now_ - reservesOf[address(token)];
        reservesOf[address(token)] = now_;
        if (credit > hint) credit = hint;
        _account(address(token), -int256(credit));
    }
}

/// @dev Doar pentru teste: PoolManager-ul Uniswap V4 pentru unlock, take, sync si settle.
contract MockUniswapV4 {
    using SafeERC20 for IERC20;

    mapping(address => int256) public delta;
    uint256 public open;
    bool public unlocked;
    address public synced;
    uint256 public syncedReserves;
    uint256 public mode; // 1 nu apeleaza inapoi

    error CurrencyNotSettled();
    error ManagerLocked();
    error AlreadyUnlocked();

    function setMode(uint256 m) external {
        mode = m;
    }

    function unlock(bytes calldata data) external returns (bytes memory result) {
        if (unlocked) revert AlreadyUnlocked();
        unlocked = true;
        if (mode != 1) result = IV4Callback(msg.sender).unlockCallback(data);
        if (open != 0) revert CurrencyNotSettled();
        unlocked = false;
    }

    function _account(address token, int256 d) private {
        if (d == 0) return;
        int256 was = delta[token];
        delta[token] = was + d;
        if (was == 0) ++open;
        else if (was + d == 0) --open;
    }

    function take(address token, address to, uint256 amount) external {
        if (!unlocked) revert ManagerLocked();
        _account(token, -int256(amount));
        IERC20(token).safeTransfer(to, amount);
    }

    function sync(address token) external {
        synced = token;
        syncedReserves = IERC20(token).balanceOf(address(this));
    }

    function settle() external payable returns (uint256 paid) {
        if (!unlocked) revert ManagerLocked();
        paid = IERC20(synced).balanceOf(address(this)) - syncedReserves;
        _account(synced, int256(paid));
        synced = address(0);
    }
}
