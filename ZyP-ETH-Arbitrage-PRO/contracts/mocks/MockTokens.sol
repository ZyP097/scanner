// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Doar pentru teste.
contract MockERC20 is ERC20 {
    uint8 private immutable _decimals;

    constructor(string memory symbol_, uint8 decimals_) ERC20(symbol_, symbol_) {
        _decimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev Token care opreste o taxa la fiecare transfer.
contract MockTaxToken is ERC20 {
    uint256 public immutable TAX_BPS;

    constructor(uint256 taxBps) ERC20("TAX", "TAX") {
        TAX_BPS = taxBps;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from == address(0) || to == address(0)) return super._update(from, to, value);
        uint256 tax = value * TAX_BPS / 10_000;
        super._update(from, address(0), tax);
        super._update(from, to, value - tax);
    }
}

/// @dev Token care incearca sa reintre in contract in timpul unui transfer.
contract MockCallbackToken is ERC20 {
    address public target;
    bytes public payload;
    bool public lastCallOk;
    bytes public lastCallResult;
    uint256 public attempts;
    address public triggerFrom;

    constructor() ERC20("EVIL", "EVIL") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address target_, address triggerFrom_, bytes calldata payload_) external {
        (target, triggerFrom, payload) = (target_, triggerFrom_, payload_);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (target != address(0) && from == triggerFrom) {
            ++attempts;
            (lastCallOk, lastCallResult) = target.call(payload);
        }
    }
}
