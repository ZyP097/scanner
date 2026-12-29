// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Pretul unui fond, citit fara schimb. Din fiecare raspuns ne trebuie doar primul cuvant.
interface IPoolPrice {
    /// @dev Uniswap V3: radical din pret, token1 pentru un token0, in format Q64.96.
    function slot0() external view returns (uint256 sqrtPriceX96);

    /// @dev Algebra (Camelot V3 si V4): acelasi pret, in acelasi format.
    function globalState() external view returns (uint256 sqrtPriceX96);

    /// @dev Camelot V2: rezerva de token0.
    function getReserves() external view returns (uint256 reserve0);
}
