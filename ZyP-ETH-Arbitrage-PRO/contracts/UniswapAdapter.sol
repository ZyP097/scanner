// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IDexAdapter} from "./interfaces/IDexAdapter.sol";
import {IUniswapV3SwapRouter} from "./interfaces/IDexRouters.sol";

/// @notice Schimb intr-un singur fond Uniswap V3. data = abi.encode(uint24 fee).
contract UniswapAdapter is IDexAdapter {
    using SafeERC20 for IERC20;

    IUniswapV3SwapRouter public immutable ROUTER;

    constructor(address router) {
        if (router.code.length == 0) revert InvalidRouter(router);
        ROUTER = IUniswapV3SwapRouter(router);
    }

    function swap(SwapRequest calldata r) external returns (uint256 amountOut) {
        if (r.data.length != 32) revert InvalidData();
        uint24 fee = abi.decode(r.data, (uint24));
        IERC20 tokenIn = IERC20(r.tokenIn);
        uint256 balanceBefore = tokenIn.balanceOf(address(this));
        tokenIn.forceApprove(address(ROUTER), r.amountIn);
        amountOut = ROUTER.exactInputSingle(
            IUniswapV3SwapRouter.ExactInputSingleParams({
                tokenIn: r.tokenIn,
                tokenOut: r.tokenOut,
                fee: fee,
                recipient: r.recipient,
                deadline: r.deadline,
                amountIn: r.amountIn,
                amountOutMinimum: r.minAmountOut,
                sqrtPriceLimitX96: 0
            })
        );
        uint256 spent = balanceBefore - tokenIn.balanceOf(address(this));
        if (spent != r.amountIn) revert PartialFill(r.amountIn - spent);
    }

    function dexName() external pure returns (string memory) {
        return "Uniswap V3";
    }

    function routers() external view returns (address[] memory list) {
        list = new address[](1);
        list[0] = address(ROUTER);
    }
}
