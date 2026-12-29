// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Structurile comune ale unei cereri de arbitraj.
library ArbitrageTypes {
    struct SwapStep {
        address adapter; // adaptorul DEX-ului, din lista aprobata
        address tokenIn;
        address tokenOut;
        uint256 quotedOut; // cat a dat simularea facuta chiar inainte de trimitere
        uint256 minOut; // minimul acceptat; nu poate fi mai departe de quotedOut decat permite slippage-ul maxim
        bytes data; // parametrii adaptorului (de ex. nivelul de taxa Uniswap)
    }

    enum PoolKind {
        UniswapV3,
        Algebra,
        ConstantProduct
    }

    /// @notice Cat de mult se poate misca un fond fata de simulare fara ca oportunitatea sa dispara (vezi IPoolPrice).
    struct Guard {
        address pool;
        PoolKind kind;
        uint256 min;
        uint256 max;
    }

    struct ArbitrageRequest {
        bytes32 opportunityId; // unic pentru fiecare oportunitate; o a doua executie este respinsa
        address asset; // tokenul imprumutat, in care se masoara si profitul
        uint256 amount;
        uint256 minProfit; // dupa comisionul Aave, inainte de gas
        uint256 deadline;
        SwapStep[] steps;
        Guard[] guards; // verificate inaintea imprumutului; lista poate fi goala
    }
}
