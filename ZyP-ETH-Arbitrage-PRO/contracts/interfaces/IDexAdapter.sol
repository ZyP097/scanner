// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Contractul comun al adaptoarelor. Un adaptor nu tine fonduri intre tranzactii si poate apela numai
/// routerele fixate la deployment; nu primeste niciodata adrese de apelat sau calldata liber.
interface IDexAdapter {
    struct SwapRequest {
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint256 minAmountOut;
        address recipient;
        uint256 deadline;
        bytes data; // parametri specifici DEX-ului, cu lungime verificata de adaptor
    }

    error InvalidData();
    error InvalidRouter(address router);
    error PartialFill(uint256 left);

    /// @dev Tokenurile de intrare trebuie sa fie deja in adaptor cand se apeleaza functia.
    function swap(SwapRequest calldata request) external returns (uint256 amountOut);

    function dexName() external view returns (string memory);
    function routers() external view returns (address[] memory);
}
