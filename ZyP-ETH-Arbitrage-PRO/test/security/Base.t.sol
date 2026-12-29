// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CamelotAdapter} from "../../contracts/CamelotAdapter.sol";
import {UniswapAdapter} from "../../contracts/UniswapAdapter.sol";
import {ZyPArbitrage} from "../../contracts/ZyPArbitrage.sol";
import {ArbitrageTypes} from "../../contracts/libraries/ArbitrageTypes.sol";
import {MockAavePool, MockAddressesProvider} from "../../contracts/mocks/MockAave.sol";
import {
    MockCamelotV2Router,
    MockCamelotV3Router,
    MockCamelotV4Router,
    MockUniswapRouter
} from "../../contracts/mocks/MockDex.sol";
import {MockFeed} from "../../contracts/mocks/MockFeed.sol";
import {MockERC20} from "../../contracts/mocks/MockTokens.sol";

/// @dev Sistemul de proba pentru testele fuzz si invariant.
abstract contract Base is Test {
    address internal constant EXECUTOR = address(0xE1);
    address internal constant TREASURY = address(0x77);
    uint256 internal constant POOL_WETH = 5_000 ether;
    uint256 internal constant POOL_USDC = 5_000_000e6;
    uint256 internal constant MIN_PROFIT = 0.0001 ether;

    ZyPArbitrage internal zyp;
    MockAavePool internal pool;
    MockERC20 internal weth;
    MockERC20 internal usdc;
    MockUniswapRouter internal uni;
    MockCamelotV3Router internal cam;
    MockFeed internal ethFeed;
    MockFeed internal usdcFeed;
    address internal uniAdapter;
    address internal camAdapter;
    uint256 internal nonce;

    function _deploy() internal {
        vm.chainId(42_161);
        vm.warp(1_800_000_000);
        weth = new MockERC20("WETH", 18);
        usdc = new MockERC20("USDC", 6);
        ethFeed = new MockFeed(8, "ETH / USD", 1550e8);
        usdcFeed = new MockFeed(8, "USDC / USD", 1e8);
        MockFeed sequencer = new MockFeed(0, "sequencer", 0);
        MockAddressesProvider provider = new MockAddressesProvider();
        pool = new MockAavePool(address(provider));
        provider.setPool(address(pool));
        weth.mint(address(pool), POOL_WETH);
        usdc.mint(address(pool), POOL_USDC);
        uni = new MockUniswapRouter();
        cam = new MockCamelotV3Router();
        MockCamelotV2Router cam2 = new MockCamelotV2Router();
        MockCamelotV4Router cam4 = new MockCamelotV4Router();
        weth.mint(address(uni), 1e30);
        weth.mint(address(cam), 1e30);
        usdc.mint(address(uni), 1e24);
        usdc.mint(address(cam), 1e24);
        uniAdapter = address(new UniswapAdapter(address(uni)));
        camAdapter = address(new CamelotAdapter(address(cam4), address(cam), address(cam2)));
        zyp = new ZyPArbitrage(address(this), 0, address(provider), address(sequencer), TREASURY);
        zyp.approveToken(address(weth), address(ethFeed), 365 days);
        zyp.approveToken(address(usdc), address(usdcFeed), 365 days);
        address[] memory r1 = new address[](1);
        r1[0] = address(uni);
        zyp.approveAdapter(uniAdapter, r1);
        address[] memory r2 = new address[](3);
        (r2[0], r2[1], r2[2]) = (address(cam4), address(cam), address(cam2));
        zyp.approveAdapter(camAdapter, r2);
        zyp.setAssetLimits(address(weth), 1_000 ether, 1e30, MIN_PROFIT);
        zyp.setAssetLimits(address(usdc), 1_500_000e6, 1e24, 1e5);
        zyp.grantRole(zyp.EXECUTOR_ROLE(), EXECUTOR);
        zyp.unpause();
    }

    /// @dev Preturi alese de fuzzer, in jurul celor din oracol.
    function _setPrices(uint256 uniPrice, uint256 camPrice) internal {
        uni.setPool(address(weth), address(usdc), 10_000 ether, 10_000 * uniPrice);
        cam.setPool(address(weth), address(usdc), 10_000 ether, 10_000 * camPrice);
    }

    function _request(bool startWeth, bool camFirst, uint256 amount, uint256 minProfit)
        internal
        returns (ArbitrageTypes.ArbitrageRequest memory r)
    {
        (address a, address b) = startWeth ? (address(weth), address(usdc)) : (address(usdc), address(weth));
        r.opportunityId = keccak256(abi.encode("fuzz", ++nonce));
        r.asset = a;
        r.amount = amount;
        r.minProfit = minProfit;
        r.deadline = block.timestamp + 60;
        r.steps = new ArbitrageTypes.SwapStep[](2);
        uint256 out1 = camFirst ? cam.quoteOut(a, b, amount) : uni.quoteOut(a, b, amount);
        r.steps[0] = _step(camFirst, a, b, out1);
        uint256 out2 = camFirst ? uni.quoteOut(b, a, out1) : cam.quoteOut(b, a, out1);
        r.steps[1] = _step(!camFirst, b, a, out2);
    }

    function _step(bool useCam, address a, address b, uint256 quoted)
        internal
        view
        returns (ArbitrageTypes.SwapStep memory)
    {
        return ArbitrageTypes.SwapStep({
            adapter: useCam ? camAdapter : uniAdapter,
            tokenIn: a,
            tokenOut: b,
            quotedOut: quoted,
            minOut: (quoted * 9_950 + 9_999) / 10_000,
            data: useCam ? abi.encode(uint8(3)) : abi.encode(uint24(500))
        });
    }
}
