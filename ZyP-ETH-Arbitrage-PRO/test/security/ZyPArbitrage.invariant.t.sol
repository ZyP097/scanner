// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ZyPArbitrage} from "../../contracts/ZyPArbitrage.sol";
import {ArbitrageTypes} from "../../contracts/libraries/ArbitrageTypes.sol";
import {MockERC20} from "../../contracts/mocks/MockTokens.sol";
import {Base} from "./Base.t.sol";

/// @dev Face la intamplare tot ce poate face lumea din jur: muta preturi, cere arbitraje bune si proaste, doneaza,
/// opreste, incearca sa fure. Invariantii trebuie sa tina dupa orice sir de actiuni.
contract Handler is Base {
    address public constant THIEF = address(0xBAD);
    uint256 public donatedWeth;
    uint256 public donatedUsdc;
    uint256 public successes;
    uint256 public attempts;

    constructor() {
        _deploy();
        _setPrices(1550e6, 1565e6);
    }

    function movePrices(uint256 a, uint256 b) external {
        _setPrices(bound(a, 1490e6, 1610e6), bound(b, 1490e6, 1610e6));
    }

    function trade(uint256 amount, bool startWeth, bool camFirst) external {
        amount = startWeth ? bound(amount, 0.01 ether, 1_000 ether) : bound(amount, 10e6, 1_500_000e6);
        ArbitrageTypes.ArbitrageRequest memory r =
            _request(startWeth, camFirst, amount, startWeth ? MIN_PROFIT : 1e5);
        ++attempts;
        vm.prank(EXECUTOR);
        try zyp.execute(r) {
            ++successes;
        } catch {}
    }

    function donate(uint256 amount, bool inWeth) external {
        amount = bound(amount, 1, 1 ether);
        if (inWeth) {
            weth.mint(address(zyp), amount);
            donatedWeth += amount;
        } else {
            amount = bound(amount, 1, 1e9);
            usdc.mint(address(zyp), amount);
            donatedUsdc += amount;
        }
    }

    function steal(uint256 how, uint256 amount) external {
        vm.startPrank(THIEF);
        how = bound(how, 0, 4);
        if (how == 0) try zyp.emergencyWithdraw(address(weth), THIEF, amount) {} catch {}
        if (how == 1) try zyp.setProfitRecipient(THIEF) {} catch {}
        if (how == 2) try zyp.executeOperation(address(weth), amount, 0, address(zyp), "") {} catch {}
        if (how == 3) try pool.flashLoanSimple(address(zyp), address(weth), 1, "", 0) {} catch {}
        if (how == 4) try zyp.pause() {} catch {}
        vm.stopPrank();
    }

    function stopAndGo() external {
        zyp.pause();
        zyp.unpause();
    }

    function wait(uint256 time) external {
        vm.warp(block.timestamp + bound(time, 1, 2 days));
        ethFeed.set(1550e8);
        usdcFeed.set(1e8);
    }

    function system() external view returns (ZyPArbitrage, MockERC20, MockERC20, address) {
        return (zyp, weth, usdc, address(pool));
    }
}

contract ZyPArbitrageInvariantTest is Test {
    Handler internal h;
    ZyPArbitrage internal zyp;
    MockERC20 internal weth;
    MockERC20 internal usdc;
    address internal pool;
    address internal constant TREASURY = address(0x77);

    function setUp() public {
        vm.chainId(42_161);
        h = new Handler();
        (zyp, weth, usdc, pool) = h.system();
        targetContract(address(h));
        bytes4[] memory s = new bytes4[](6);
        (s[0], s[1], s[2]) = (h.movePrices.selector, h.trade.selector, h.donate.selector);
        (s[3], s[4], s[5]) = (h.steal.selector, h.stopAndGo.selector, h.wait.selector);
        targetSelector(FuzzSelector({addr: address(h), selectors: s}));
    }

    /// Aave primeste mereu inapoi principalul plus comisionul exact.
    function invariant_AaveIsAlwaysRepaid() public view {
        (,, uint256 premiumsWeth,) = zyp.stats(address(weth));
        (,, uint256 premiumsUsdc,) = zyp.stats(address(usdc));
        assertEq(weth.balanceOf(pool), 5_000 ether + premiumsWeth);
        assertEq(usdc.balanceOf(pool), 5_000_000e6 + premiumsUsdc);
    }

    /// Profitul din evidenta este exact cel ajuns la trezorerie.
    function invariant_ProfitMatchesTreasury() public view {
        (,,, uint256 profitWeth) = zyp.stats(address(weth));
        (,,, uint256 profitUsdc) = zyp.stats(address(usdc));
        assertEq(weth.balanceOf(TREASURY), profitWeth);
        assertEq(usdc.balanceOf(TREASURY), profitUsdc);
    }

    /// In contract raman numai donatiile; nimic nu poate iesi fara administrator.
    function invariant_ContractKeepsOnlyDonations() public view {
        assertEq(weth.balanceOf(address(zyp)), h.donatedWeth());
        assertEq(usdc.balanceOf(address(zyp)), h.donatedUsdc());
    }

    function invariant_ThiefGetsNothing() public view {
        assertEq(weth.balanceOf(h.THIEF()) + usdc.balanceOf(h.THIEF()), 0);
        assertEq(zyp.profitRecipient(), TREASURY);
        assertFalse(zyp.paused());
    }

    function invariant_NoAllowanceLeft() public view {
        assertEq(weth.allowance(address(zyp), pool) + usdc.allowance(address(zyp), pool), 0);
    }
}
