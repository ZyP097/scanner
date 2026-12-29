// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @dev Doar pentru reteaua locala de probe: Multicall3 (functia folosita de backend).
contract MockMulticall3 {
    struct Call3 {
        address target;
        bool allowFailure;
        bytes callData;
    }

    struct Result {
        bool success;
        bytes returnData;
    }

    function aggregate3(Call3[] calldata calls) external payable returns (Result[] memory results) {
        results = new Result[](calls.length);
        for (uint256 i; i < calls.length; ++i) {
            (results[i].success, results[i].returnData) = calls[i].target.call(calls[i].callData);
            require(results[i].success || calls[i].allowFailure, "Multicall3: call failed");
        }
    }
}

/// @dev Doar pentru reteaua locala: precompilatul ArbSys de la adresa 0x64.
contract MockArbSys {
    function arbBlockNumber() external view returns (uint256) {
        return block.number;
    }
}

/// @dev Doar pentru reteaua locala: spune unde tine Aave lichiditatea fiecarui token.
contract MockAaveDataProvider {
    address private immutable POOL;

    constructor(address pool) {
        POOL = pool;
    }

    function getReserveTokensAddresses(address) external view returns (address, address, address) {
        return (POOL, address(0), address(0));
    }
}

/// @dev Doar pentru reteaua locala: fabrica fara niciun fond.
contract MockEmptyFactory {
    function getPair(address, address) external pure returns (address) {
        return address(0);
    }

    function poolByPair(address, address) external pure returns (address) {
        return address(0);
    }
}
