// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ICamelotV3SwapRouter, ICamelotV4SwapRouter, IUniswapV3SwapRouter} from "../interfaces/IDexRouters.sol";

/// @dev Doar pentru teste: un schimb cu produs constant si taxa, cu acelasi ABI ca routerele reale.
abstract contract MockPools {
    using SafeERC20 for IERC20;

    mapping(address => mapping(address => uint256)) public reserve; // reserve[a][b] = cat a este in perechea a/b
    uint256 public feePpm;
    bool public fillHalf; // simuleaza un fond fara destula lichiditate: consuma doar jumatate
    address public factory = address(0xFAC);

    error TooLittleReceived();
    error Expired();
    error NoPool();

    function setPool(address a, address b, uint256 ra, uint256 rb) external {
        (reserve[a][b], reserve[b][a]) = (ra, rb);
    }

    function setFactory(address f) external {
        factory = f;
    }

    function setFee(uint256 ppm) external {
        feePpm = ppm;
    }

    function setFillHalf(bool v) external {
        fillHalf = v;
    }

    function quoteOut(address a, address b, uint256 amountIn) public view returns (uint256) {
        (uint256 ra, uint256 rb) = (reserve[a][b], reserve[b][a]);
        if (ra == 0 || rb == 0) revert NoPool();
        uint256 x = amountIn * (1e6 - feePpm) / 1e6;
        return rb * x / (ra + x);
    }

    function _trade(address a, address b, uint256 amountIn, uint256 min, address to, uint256 deadline)
        internal
        returns (uint256 out)
    {
        if (block.timestamp > deadline) revert Expired();
        if (fillHalf) amountIn /= 2;
        out = quoteOut(a, b, amountIn);
        if (out < min) revert TooLittleReceived();
        IERC20(a).safeTransferFrom(msg.sender, address(this), amountIn);
        reserve[a][b] += amountIn;
        reserve[b][a] -= out;
        IERC20(b).safeTransfer(to, out);
    }
}

contract MockUniswapRouter is MockPools {
    constructor() {
        feePpm = 500;
    }

    function exactInputSingle(IUniswapV3SwapRouter.ExactInputSingleParams calldata p) external returns (uint256) {
        return _trade(p.tokenIn, p.tokenOut, p.amountIn, p.amountOutMinimum, p.recipient, p.deadline);
    }
}

contract MockCamelotV3Router is MockPools {
    constructor() {
        feePpm = 100;
    }

    function exactInputSingle(ICamelotV3SwapRouter.ExactInputSingleParams calldata p) external returns (uint256) {
        return _trade(p.tokenIn, p.tokenOut, p.amountIn, p.amountOutMinimum, p.recipient, p.deadline);
    }
}

contract MockCamelotV4Router is MockPools {
    constructor() {
        feePpm = 100;
    }

    function exactInputSingle(ICamelotV4SwapRouter.ExactInputSingleParams calldata p) external returns (uint256) {
        require(p.deployer == address(0));
        return _trade(p.tokenIn, p.tokenOut, p.amountIn, p.amountOutMinimum, p.recipient, p.deadline);
    }
}

contract MockCamelotV2Router is MockPools {
    constructor() {
        feePpm = 3000;
    }

    function swapExactTokensForTokensSupportingFeeOnTransferTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        address,
        uint256 deadline
    ) external {
        _trade(path[0], path[1], amountIn, amountOutMin, to, deadline);
    }
}

/// @dev Doar pentru teste: un fond al carui pret se poate citi, cu cele trei interfete folosite de protectia dinaintea imprumutului.
contract MockPoolPrice {
    uint256 public value;

    function set(uint256 v) external {
        value = v;
    }

    function slot0() external view returns (uint160, int24, uint16, uint16, uint16, uint8, bool) {
        return (uint160(value), 0, 0, 0, 0, 0, true);
    }

    function globalState() external view returns (uint160, int24, uint16, uint16, uint16, uint8, uint8, bool) {
        return (uint160(value), 0, 0, 0, 0, 0, 0, true);
    }

    function getReserves() external view returns (uint112, uint112, uint16, uint16) {
        return (uint112(value), 1, 0, 0);
    }
}
