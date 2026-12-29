// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IDexAdapter} from "./interfaces/IDexAdapter.sol";
import {ICamelotV2Router, ICamelotV3SwapRouter, ICamelotV4SwapRouter} from "./interfaces/IDexRouters.sol";

/// @notice Schimb intr-un fond Camelot V4 (Algebra Integral), V3 (Algebra 1.9) sau V2. data = abi.encode(uint8 versiune).
contract CamelotAdapter is IDexAdapter {
    using SafeERC20 for IERC20;

    uint8 public constant V2 = 2;
    uint8 public constant V3 = 3;
    uint8 public constant V4 = 4;

    ICamelotV4SwapRouter public immutable ROUTER_V4;
    ICamelotV3SwapRouter public immutable ROUTER_V3;
    ICamelotV2Router public immutable ROUTER_V2;

    constructor(address routerV4, address routerV3, address routerV2) {
        if (routerV4.code.length == 0) revert InvalidRouter(routerV4);
        if (routerV3.code.length == 0) revert InvalidRouter(routerV3);
        if (routerV2.code.length == 0) revert InvalidRouter(routerV2);
        ROUTER_V4 = ICamelotV4SwapRouter(routerV4);
        ROUTER_V3 = ICamelotV3SwapRouter(routerV3);
        ROUTER_V2 = ICamelotV2Router(routerV2);
    }

    function swap(SwapRequest calldata r) external returns (uint256 amountOut) {
        if (r.data.length != 32) revert InvalidData();
        uint8 version = abi.decode(r.data, (uint8));
        IERC20 tokenIn = IERC20(r.tokenIn);
        uint256 balanceBefore = tokenIn.balanceOf(address(this));
        if (version == V3) amountOut = _swapV3(r);
        else if (version == V4) amountOut = _swapV4(r);
        else if (version == V2) amountOut = _swapV2(r);
        else revert InvalidData();
        uint256 spent = balanceBefore - tokenIn.balanceOf(address(this));
        if (spent != r.amountIn) revert PartialFill(r.amountIn - spent);
    }

    function dexName() external pure returns (string memory) {
        return "Camelot";
    }

    function routers() external view returns (address[] memory list) {
        list = new address[](3);
        list[0] = address(ROUTER_V4);
        list[1] = address(ROUTER_V3);
        list[2] = address(ROUTER_V2);
    }

    function _swapV4(SwapRequest calldata r) private returns (uint256) {
        IERC20(r.tokenIn).forceApprove(address(ROUTER_V4), r.amountIn);
        return ROUTER_V4.exactInputSingle(
            ICamelotV4SwapRouter.ExactInputSingleParams({
                tokenIn: r.tokenIn,
                tokenOut: r.tokenOut,
                deployer: address(0),
                recipient: r.recipient,
                deadline: r.deadline,
                amountIn: r.amountIn,
                amountOutMinimum: r.minAmountOut,
                limitSqrtPrice: 0
            })
        );
    }

    function _swapV3(SwapRequest calldata r) private returns (uint256) {
        IERC20(r.tokenIn).forceApprove(address(ROUTER_V3), r.amountIn);
        return ROUTER_V3.exactInputSingle(
            ICamelotV3SwapRouter.ExactInputSingleParams({
                tokenIn: r.tokenIn,
                tokenOut: r.tokenOut,
                recipient: r.recipient,
                deadline: r.deadline,
                amountIn: r.amountIn,
                amountOutMinimum: r.minAmountOut,
                limitSqrtPrice: 0
            })
        );
    }

    /// @dev Routerul V2 nu intoarce suma primita, deci o masuram in soldul destinatarului.
    function _swapV2(SwapRequest calldata r) private returns (uint256) {
        IERC20(r.tokenIn).forceApprove(address(ROUTER_V2), r.amountIn);
        address[] memory path = new address[](2);
        path[0] = r.tokenIn;
        path[1] = r.tokenOut;
        IERC20 tokenOut = IERC20(r.tokenOut);
        uint256 received = tokenOut.balanceOf(r.recipient);
        ROUTER_V2.swapExactTokensForTokensSupportingFeeOnTransferTokens(
            r.amountIn, r.minAmountOut, path, r.recipient, address(0), r.deadline
        );
        return tokenOut.balanceOf(r.recipient) - received;
    }
}
