// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ArbitrageTypes} from "../../contracts/libraries/ArbitrageTypes.sol";
import {Base} from "./Base.t.sol";

contract ZyPArbitrageFuzzTest is Base {
    function setUp() public {
        _deploy();
    }

    /// Oricare ar fi preturile si suma: ori castigam cel putin minimul si Aave isi primeste banii, ori nu se schimba nimic.
    function testFuzz_ProfitOrNothing(uint256 pUni, uint256 pCam, uint256 amount, bool startWeth, bool camFirst) public {
        _setPrices(bound(pUni, 1500e6, 1600e6), bound(pCam, 1500e6, 1600e6));
        amount = startWeth ? bound(amount, 0.001 ether, 1_000 ether) : bound(amount, 1e6, 1_500_000e6);
        uint256 min = startWeth ? MIN_PROFIT : 1e5;
        ArbitrageTypes.ArbitrageRequest memory r = _request(startWeth, camFirst, amount, min);
        uint256 premium = (amount * 5 + 5_000) / 10_000;

        vm.prank(EXECUTOR);
        try zyp.execute(r) returns (uint256 profit) {
            assertGe(profit, min);
            assertEq(profit, r.steps[1].quotedOut - amount - premium);
            assertEq((startWeth ? weth : usdc).balanceOf(TREASURY), profit);
            assertEq(weth.balanceOf(address(pool)), POOL_WETH + (startWeth ? premium : 0));
            assertEq(usdc.balanceOf(address(pool)), POOL_USDC + (startWeth ? 0 : premium));
        } catch {
            assertEq(weth.balanceOf(TREASURY) + usdc.balanceOf(TREASURY), 0);
            assertEq(weth.balanceOf(address(pool)), POOL_WETH);
            assertEq(usdc.balanceOf(address(pool)), POOL_USDC);
            assertFalse(zyp.executed(r.opportunityId));
        }
        assertEq(weth.balanceOf(address(zyp)) + usdc.balanceOf(address(zyp)), 0);
    }

    /// Daca un traseu este cu adevarat profitabil si in limite, contractul il executa: verificarile nu blocheaza degeaba.
    function testFuzz_ExecutesWhenProfitable(uint256 gap, uint256 amount) public {
        gap = bound(gap, 60, 150); // 0,6% - 1,5%
        _setPrices(1550e6, 1550e6 * (10_000 + gap) / 10_000);
        amount = bound(amount, 0.1 ether, 5 ether);
        ArbitrageTypes.ArbitrageRequest memory r = _request(true, true, amount, MIN_PROFIT);
        vm.assume(r.steps[1].quotedOut > amount + (amount * 5 + 5_000) / 10_000 + MIN_PROFIT);
        vm.prank(EXECUTOR);
        assertGe(zyp.execute(r), MIN_PROFIT);
    }

    /// Cereri cu adrese si date la intamplare nu pot misca bani, nici macar venite de la executor.
    function testFuzz_GarbageNeverMovesFunds(
        bytes32 id,
        address a1,
        address t1,
        address a2,
        address t2,
        uint256 amount,
        bytes calldata d
    ) public {
        _setPrices(1550e6, 1565e6);
        ArbitrageTypes.ArbitrageRequest memory r;
        (r.opportunityId, r.asset, r.amount, r.minProfit, r.deadline) =
            (id, address(weth), amount, MIN_PROFIT, block.timestamp + 60);
        r.steps = new ArbitrageTypes.SwapStep[](2);
        r.steps[0] = ArbitrageTypes.SwapStep(a1, address(weth), t1, 100, 100, d);
        r.steps[1] = ArbitrageTypes.SwapStep(a2, t2, address(weth), 100, 100, d);
        vm.prank(EXECUTOR);
        try zyp.execute(r) {
            fail();
        } catch {}
        assertEq(weth.balanceOf(address(pool)), POOL_WETH);
    }

    /// Oricine altcineva decat executorul este respins, indiferent de cerere.
    function testFuzz_OnlyExecutor(address caller, uint256 amount) public {
        vm.assume(caller != EXECUTOR);
        _setPrices(1550e6, 1570e6);
        ArbitrageTypes.ArbitrageRequest memory r = _request(true, true, bound(amount, 0.1 ether, 5 ether), MIN_PROFIT);
        vm.prank(caller);
        vm.expectRevert();
        zyp.execute(r);
    }

    /// Slippage-ul acceptat nu depaseste niciodata limita din contract.
    function testFuzz_SlippageBound(uint256 quoted, uint256 minOut, uint16 bps) public {
        bps = uint16(bound(bps, 0, 200));
        zyp.setMaxSlippage(bps);
        _setPrices(1550e6, 1565e6);
        ArbitrageTypes.ArbitrageRequest memory r = _request(true, true, 1 ether, MIN_PROFIT);
        quoted = bound(quoted, 1, 1e30);
        minOut = bound(minOut, 0, 1e30);
        (r.steps[0].quotedOut, r.steps[0].minOut) = (quoted, minOut);
        bool allowed = minOut != 0 && minOut <= quoted && minOut * 10_000 >= quoted * (10_000 - bps);
        vm.prank(EXECUTOR);
        try zyp.execute(r) {
            assertTrue(allowed);
        } catch (bytes memory reason) {
            if (!allowed) assertEq(bytes4(reason), bytes4(keccak256("SlippageTooHigh(uint256,uint256)")));
        }
    }

    /// Volumul zilnic nu poate fi depasit, oricum ar fi impartite cererile.
    function testFuzz_DailyVolume(uint256[6] memory amounts) public {
        _setPrices(1550e6, 1565e6);
        zyp.setAssetLimits(address(weth), 5 ether, 12 ether, MIN_PROFIT);
        uint256 used;
        for (uint256 i; i < amounts.length; ++i) {
            uint256 amount = bound(amounts[i], 0.1 ether, 5 ether);
            ArbitrageTypes.ArbitrageRequest memory r = _request(true, true, amount, MIN_PROFIT);
            vm.prank(EXECUTOR);
            try zyp.execute(r) {
                used += amount;
            } catch {}
            assertLe(used, 12 ether);
            assertEq(zyp.remainingDailyVolume(address(weth)), 12 ether - used);
        }
    }
}
