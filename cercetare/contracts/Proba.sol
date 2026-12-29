// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Codul pus, numai in simulare (eth_call cu state override), la adresa expeditorului unei tranzactii deja facute:
/// repeta apelul lui la o stare mai veche a retelei si spune cat s-au schimbat soldurile. Nu se publica nicaieri.
contract Proba {
    function joaca(address to, uint256 value, bytes calldata data, address[] calldata tokens, address[] calldata who)
        external
        returns (bool ok, uint256 gas, int256[] memory d)
    {
        uint256 n = tokens.length;
        d = new int256[](n);
        for (uint256 i; i < n; ++i) d[i] = -int256(sold(tokens[i], who[i]));
        uint256 g = gasleft();
        (ok,) = to.call{value: value}(data);
        gas = g - gasleft();
        for (uint256 i; i < n; ++i) d[i] += int256(sold(tokens[i], who[i]));
    }

    function sold(address t, address w) private view returns (uint256 b) {
        if (t == address(0)) return w.balance;
        (bool s, bytes memory r) = t.staticcall(abi.encodeWithSelector(0x70a08231, w));
        if (s && r.length >= 32) b = abi.decode(r, (uint256));
    }

    receive() external payable {}
}
