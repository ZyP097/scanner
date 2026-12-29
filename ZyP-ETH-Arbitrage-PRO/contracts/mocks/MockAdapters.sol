// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IDexAdapter} from "../interfaces/IDexAdapter.sol";

/// @dev Doar pentru teste: adaptor care minte despre suma livrata sau fura tokenurile.
contract MockLyingAdapter is IDexAdapter {
    address private immutable _router;
    uint256 public deliver;

    constructor(address router) {
        _router = router;
    }

    function setDeliver(uint256 amount) external {
        deliver = amount;
    }

    function swap(SwapRequest calldata r) external returns (uint256) {
        if (deliver != 0) IERC20(r.tokenOut).transfer(r.recipient, deliver);
        return type(uint128).max; // pretinde ca a livrat enorm
    }

    function dexName() external pure returns (string memory) {
        return "Lying";
    }

    function routers() external view returns (address[] memory list) {
        list = new address[](1);
        list[0] = _router;
    }
}

/// @dev Doar pentru teste: apeleaza direct callback-ul contractului, ca un atacator.
contract MockAttacker {
    function callback(address target, address asset, uint256 amount, address initiator, bytes calldata params) external {
        (bool ok, bytes memory data) = target.call(
            abi.encodeWithSignature(
                "executeOperation(address,uint256,uint256,address,bytes)", asset, amount, 0, initiator, params
            )
        );
        if (!ok) {
            assembly {
                revert(add(data, 32), mload(data))
            }
        }
    }

    /// @dev Cere pool-ului un imprumut in numele contractului nostru.
    function forceLoan(address pool, address target, address asset, uint256 amount, bytes calldata params) external {
        (bool ok, bytes memory data) = pool.call(
            abi.encodeWithSignature(
                "flashLoanSimple(address,address,uint256,bytes,uint16)", target, asset, amount, params, 0
            )
        );
        if (!ok) {
            assembly {
                revert(add(data, 32), mload(data))
            }
        }
    }
}
