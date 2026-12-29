// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

interface IWETH { function deposit() external payable; function withdraw(uint256) external; }
interface IV2 { function swap(uint256, uint256, address, bytes calldata) external; }
interface ISol { function getAmountOut(uint256, address) external view returns (uint256); }
interface IV3 { function swap(address, bool, int256, uint160, bytes calldata) external returns (int256, int256); }
struct Key { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }
struct Params { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }
interface IManager {
    function unlock(bytes calldata) external returns (bytes memory);
    function swap(Key memory, Params memory, bytes calldata) external returns (int256);
    function sync(address) external;
    function settle() external payable returns (uint256);
    function take(address, address, uint256) external;
}
interface IFluid { function swapIn(bool, uint256, uint256, address) external payable returns (uint256); }
interface IMetric { function swap(address, bool, int128, uint128, bytes calldata, bytes calldata) external returns (int128, int128); }
interface IWoo { function swap(address, address, uint256, uint256, address, address) external returns (uint256); }
interface IDodo { function sellBase(address) external returns (uint256); function sellQuote(address) external returns (uint256); }
interface ILB { function swap(bool, address) external returns (bytes32); }
struct MavParams { uint256 amount; bool tokenAIn; bool exactOutput; int32 tickLimit; }
interface IMav { function swap(address, MavParams memory, bytes calldata) external returns (uint256, uint256); }
struct BSwap { bytes32 poolId; uint256 assetInIndex; uint256 assetOutIndex; uint256 amount; bytes userData; }
struct SSwap { bytes32 poolId; uint8 kind; address assetIn; address assetOut; uint256 amount; bytes userData; }
struct Funds { address sender; bool fromInternalBalance; address recipient; bool toInternalBalance; }
interface IVault2 {
    function queryBatchSwap(uint8, BSwap[] memory, address[] memory, Funds memory) external returns (int256[] memory);
    function swap(SSwap memory, Funds memory, uint256, uint256) external payable returns (uint256);
}
struct B3Swap { uint8 kind; address pool; address tokenIn; address tokenOut; uint256 amountGivenRaw; uint256 limitRaw; bytes userData; }
interface IVault3 {
    function unlock(bytes calldata) external returns (bytes memory);
    function swap(B3Swap memory) external returns (uint256, uint256, uint256);
    function settle(address, uint256) external returns (uint256);
    function sendTo(address, address, uint256) external;
}
interface IPsm { function swapExactIn(address, address, uint256, uint256, address, uint256) external returns (uint256); }
interface IWombat { function swap(address, address, uint256, uint256, address, uint256) external returns (uint256, uint256); }

/// DOAR SIMULARE, ca Sim.sol: nu este publicat pe nicio retea, ruleaza doar in eth_call cu ETH fictiv.
/// In plus fata de Sim.sol stie Curve, Fluid, Metric, WOOFi, DODO, Liquidity Book, Balancer V2 si V3, Maverick V2, Spark PSM3 si Wombat,
/// citeste compact starea fondurilor obisnuite (s) si cere cotatii fondurilor fara formula simpla (q).
contract Sim {
    uint160 private constant MIN = 4295128740;
    uint160 private constant MAX = 1461446703485210103287273052203988822378723970341;
    address private constant VAULT2 = 0xBA12222222228d8Ba445958a75a0704d566BF2C8;
    address private constant VAULT3 = 0xbA1333333333a1BA1108E8412f11850A5C319bA9;
    error FluidDexSwapResult(uint256);

    // ---------- stare compacta ----------
    // cuvinte: fel | adresa<<8; la V4 urmeaza id-ul, la fondurile stabile urmeaza token, suma 1, suma 2. Raspuns: blocul, apoi cate 2 cuvinte pe fond.
    function s(uint256[] calldata d, uint256 n) external view returns (uint256[] memory r) {
        r = new uint256[](n * 2 + 1);
        r[0] = _block();
        uint256 o = 1;
        for (uint256 i; i < d.length; o += 2) {
            uint256 k = uint8(d[i]);
            address p = address(uint160(d[i] >> 8));
            i++;
            bytes memory q;
            if (k == 1) {
                q = _get(p, abi.encodeWithSelector(0x3850c7bd));
                r[o] = _w(q, 0);
                r[o + 1] = _w(_get(p, abi.encodeWithSelector(0x1a686502)), 0);
            } else if (k == 2) {
                q = _get(p, abi.encodeWithSelector(0xe76c01e4));
                r[o] = _w(q, 0) | (_w(q, 2) & 0xffffff) << 160 | (_w(q, 3) & 0xffffff) << 184;
                r[o + 1] = _w(_get(p, abi.encodeWithSelector(0x1a686502)), 0);
            } else if (k == 3) {
                uint256 id = d[i++];
                q = _get(p, abi.encodeWithSelector(0xc815641c, id));
                r[o] = _w(q, 0) | (_w(q, 2) & 0xffffff) << 160 | (_w(q, 3) & 0xffffff) << 184;
                r[o + 1] = _w(_get(p, abi.encodeWithSelector(0xfa6793d5, id)), 0);
            } else if (k == 5) {
                r[o] = _w(_get(p, abi.encodeWithSelector(0xf140a35a, d[i + 1], d[i])), 0);
                r[o + 1] = _w(_get(p, abi.encodeWithSelector(0xf140a35a, d[i + 2], d[i])), 0);
                i += 3;
            } else {
                q = _get(p, abi.encodeWithSelector(0x0902f1ac));
                r[o] = uint128(_w(q, 0)) | (k == 6 ? _w(q, 2) << 128 : 0);
                r[o + 1] = uint128(_w(q, 1)) | (k == 6 ? _w(q, 3) << 128 : 0);
            }
        }
    }

    // ---------- cotatii ----------
    // cate 5 cuvinte: tip si parametri, fond, token intrare, token iesire, suma. Raspuns: blocul, apoi cat iese (0 = nu merge sau nu incape toata suma)
    function q(uint256[] calldata d) external returns (uint256[] memory r) {
        uint256 n = d.length / 5;
        r = new uint256[](n + 1);
        r[0] = _block();
        for (uint256 i; i < n; i++) {
            uint256 o = i * 5;
            try this.q1{gas: 2500000}(d[o], address(uint160(d[o + 1])), address(uint160(d[o + 2])), address(uint160(d[o + 3])), d[o + 4]) returns (uint256 v) {
                r[i + 1] = v;
            } catch {}
        }
    }

    function q1(uint256 w, address pool, address a, address b, uint256 amount) external returns (uint256 out) {
        uint256 k = uint8(w);
        uint256 f = w >> 8;
        if (k == 4) {
            out = _w(_get(pool, abi.encodeWithSelector(uint8(f >> 16) == 1 ? bytes4(0x556d6e9f) : bytes4(0x5e0d443f), uint256(uint8(f)), uint256(uint8(f >> 8)), amount)), 0);
        } else if (k == 5) {
            try IFluid(pool).swapIn{value: f & 2 != 0 ? amount : 0}(f & 1 != 0, amount, 0, 0x000000000000000000000000000000000000dEaD) {} catch (bytes memory e) {
                if (e.length == 36 && bytes4(e) == FluidDexSwapResult.selector) assembly { out := mload(add(e, 36)) }
            }
        } else if (k == 6) {
            try IMetric(pool).swap(address(this), f & 1 != 0, int128(int256(amount)), f & 1 != 0 ? 0 : type(uint128).max, abi.encode(address(0)), "") {} catch (bytes memory e) {
                if (e.length == 64) {
                    (int256 d0, int256 d1) = abi.decode(e, (int256, int256));
                    if (uint256(d0 > 0 ? d0 : d1) == amount) out = uint256(-(d0 < 0 ? d0 : d1));
                }
            }
        } else if (k == 7) {
            out = _w(_get(pool, abi.encodeWithSignature("query(address,address,uint256)", a, b, amount)), 0);
        } else if (k == 8) {
            out = _w(_get(pool, f & 1 != 0 ? abi.encodeWithSignature("querySellBase(address,uint256)", address(this), amount) : abi.encodeWithSignature("querySellQuote(address,uint256)", address(this), amount)), 0);
        } else if (k == 9) {
            bytes memory x = _get(pool, abi.encodeWithSignature("getSwapOut(uint128,bool)", uint128(amount), f & 1 != 0));
            if (_w(x, 0) == 0) out = _w(x, 1);
        } else if (k == 10) {
            BSwap[] memory sw = new BSwap[](1);
            sw[0] = BSwap(bytes32(uint256(uint160(pool)) << 96 | w >> 160), 0, 1, amount, "");
            address[] memory t = new address[](2);
            (t[0], t[1]) = (a, b);
            int256[] memory y = IVault2(VAULT2).queryBatchSwap(0, sw, t, Funds(address(this), false, address(this), false));
            if (y[1] < 0) out = uint256(-y[1]);
        } else if (k == 11) {
            try IVault3(VAULT3).unlock(abi.encodeCall(this.b3, (pool, a, b, amount, false))) {} catch (bytes memory e) {
                if (e.length == 32) out = abi.decode(e, (uint256));
            }
        } else if (k == 12) {
            try IMav(pool).swap(address(this), MavParams(amount, f & 1 != 0, false, f & 1 != 0 ? type(int32).max : type(int32).min), hex"01") {} catch (bytes memory e) {
                if (e.length == 64) {
                    (uint256 i, uint256 o) = abi.decode(e, (uint256, uint256));
                    if (i == amount) out = o;
                }
            }
        } else if (k == 13) {
            out = _w(_get(pool, abi.encodeWithSignature("previewSwapExactIn(address,address,uint256)", a, b, amount)), 0);
        } else if (k == 15) {
            out = _w(_get(pool, abi.encodeWithSignature("quotePotentialSwap(address,address,int256)", a, b, int256(amount))), 0);
        }
    }

    // ---------- simulare ----------
    // la fel ca in Sim.sol: d[0] = numarul total de sume; apoi, pentru fiecare traseu:
    // nr. schimburi | schimburi pregatitoare<<8, cate 4 cuvinte pe schimb (tip si parametri, fond, token intrare, token iesire), nr. sume, sumele
    // raspuns, pentru fiecare suma, 6 cuvinte: cat iese, gasul, cu cat s-a pornit si cat a iesit din primele 3 schimburi (0 daca a esuat)
    function run(address weth, uint256[] calldata d) external returns (uint256[] memory r) {
        r = new uint256[](d[0] * 6 + 1);
        r[d[0] * 6] = _block();
        uint256 i = 1;
        uint256 o;
        while (i < d.length) {
            uint256 pre = d[i] >> 8;
            uint256 len = uint8(d[i]) * 4;
            uint256[] calldata hops = d[i + 1:i + 1 + len];
            i += 1 + len;
            uint256 n = d[i++];
            for (uint256 k; k < n; k++) {
                try this.one{gas: 3000000}(weth, hops, d[i + k], pre * 4) {} catch (bytes memory b) {
                    if (b.length == 192) {
                        uint256[6] memory z = abi.decode(b, (uint256[6]));
                        for (uint256 j; j < 6; j++) r[o + j] = z[j];
                    }
                }
                o += 6;
            }
            i += n;
        }
    }

    // se termina mereu cu revert, ca fiecare suma sa porneasca de la aceeasi stare
    function one(address weth, uint256[] calldata h, uint256 amount, uint256 pre) external {
        IWETH(weth).deposit{value: amount}();
        uint256[6] memory z;
        z[1] = gasleft();
        z[2] = amount;
        for (uint256 i; i < h.length; i += 4) {
            if (i == pre) (z[1], z[2]) = (gasleft(), amount);
            amount = _hop(weth, h[i], address(uint160(h[i + 1])), address(uint160(h[i + 2])), address(uint160(h[i + 3])), amount);
            if (i >= pre && i < pre + 12) z[3 + (i - pre) / 4] = amount;
        }
        z[1] -= gasleft();
        z[0] = amount;
        assembly {
            revert(z, 192)
        }
    }

    function _hop(address weth, uint256 w, address pool, address a, address b, uint256 amount) private returns (uint256) {
        uint256 kind = uint8(w);
        uint256 before = _bal(b, address(this));
        bool z = a < b;
        if (kind == 1) {
            IV3(pool).swap(address(this), z, int256(amount), z ? MIN : MAX, abi.encode(a));
        } else if (kind == 3) {
            IManager(pool).unlock(abi.encode(weth, w, a, b, amount));
        } else if (kind > 3) {
            _ext(weth, w, pool, a, b, amount);
        } else {
            _send(a, pool, amount);
            bytes memory x = _get(pool, abi.encodeWithSelector(0x0902f1ac));
            (uint256 rIn, uint256 rOut) = (_w(x, z ? 0 : 1), _w(x, z ? 1 : 0));
            uint256 got = _bal(a, pool) - rIn; // cat a ajuns de fapt in fond
            uint256 out;
            if (kind == 0) {
                uint256 f = got * (1e6 - uint24(w >> 8));
                out = f * rOut / (rIn * 1e6 + f);
            } else {
                out = ISol(pool).getAmountOut(got, a);
            }
            IV2(pool).swap(z ? 0 : out, z ? out : 0, address(this), "");
        }
        return _bal(b, address(this)) - before;
    }

    function _ext(address weth, uint256 w, address pool, address a, address b, uint256 amount) private {
        uint256 k = uint8(w);
        uint256 f = w >> 8;
        if (k == 4) {
            _approve(a, pool, amount);
            (bool ok,) = pool.call(abi.encodeWithSelector(uint8(f >> 16) == 1 ? bytes4(0x5b41b908) : bytes4(0x3df02124), uint256(uint8(f)), uint256(uint8(f >> 8)), amount, uint256(0)));
            require(ok);
        } else if (k == 5) {
            uint256 v;
            if (f & 2 != 0) {
                IWETH(weth).withdraw(amount);
                v = amount;
            } else {
                _approve(a, pool, amount);
            }
            uint256 out = IFluid(pool).swapIn{value: v}(f & 1 != 0, amount, 0, address(this));
            if (f & 4 != 0) IWETH(weth).deposit{value: out}();
        } else if (k == 6) {
            IMetric(pool).swap(address(this), f & 1 != 0, int128(int256(amount)), f & 1 != 0 ? 0 : type(uint128).max, abi.encode(a), "");
        } else if (k == 7) {
            _send(a, pool, amount);
            IWoo(pool).swap(a, b, amount, 0, address(this), address(this));
        } else if (k == 8) {
            _send(a, pool, amount);
            if (f & 1 != 0) IDodo(pool).sellBase(address(this));
            else IDodo(pool).sellQuote(address(this));
        } else if (k == 9) {
            _send(a, pool, amount);
            ILB(pool).swap(f & 1 != 0, address(this));
        } else if (k == 10) {
            _approve(a, VAULT2, amount);
            IVault2(VAULT2).swap(SSwap(bytes32(uint256(uint160(pool)) << 96 | w >> 160), 0, a, b, amount, ""), Funds(address(this), false, address(this), false), 0, block.timestamp);
        } else if (k == 11) {
            IVault3(VAULT3).unlock(abi.encodeCall(this.b3, (pool, a, b, amount, true)));
        } else if (k == 12) {
            _send(a, pool, amount);
            IMav(pool).swap(address(this), MavParams(amount, f & 1 != 0, false, f & 1 != 0 ? type(int32).max : type(int32).min), "");
        } else if (k == 13) {
            _approve(a, pool, amount);
            IPsm(pool).swapExactIn(a, b, amount, 0, address(this), 0);
        } else if (k == 15) {
            _approve(a, pool, amount);
            IWombat(pool).swap(a, b, amount, 0, address(this), block.timestamp);
        } else {
            revert();
        }
    }

    // apelat de seiful Balancer V3 in timpul unlock
    function b3(address pool, address a, address b, uint256 amount, bool pay) external {
        (,, uint256 out) = IVault3(VAULT3).swap(B3Swap(0, pool, a, b, amount, 0, ""));
        if (!pay) assembly {
            mstore(0, out)
            revert(0, 32)
        }
        _send(a, VAULT3, amount);
        IVault3(VAULT3).settle(a, amount);
        IVault3(VAULT3).sendTo(b, address(this), out);
    }

    // apelat de Maverick doar la cotatie: intoarce sumele prin revert
    function maverickV2SwapCallback(address, uint256 i, uint256 o, bytes calldata) external pure {
        assembly {
            mstore(0, i)
            mstore(32, o)
            revert(0, 64)
        }
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (address weth, uint256 w, address a, address b, uint256 amount) = abi.decode(data, (address, uint256, address, address, uint256));
        IManager m = IManager(msg.sender);
        if (a == weth) {
            IWETH(weth).withdraw(amount);
            a = address(0);
        }
        bool toEth = b == weth;
        if (toEth) b = address(0);
        bool z = a < b;
        int256 d = m.swap(Key(z ? a : b, z ? b : a, uint24(w >> 8), int24(uint24(w >> 40)), address(uint160(w >> 96))), Params(z, -int256(amount), z ? MIN : MAX), "");
        int128 d0 = int128(d >> 128);
        int128 d1 = int128(d);
        uint256 pay = uint128(-(z ? d0 : d1));
        uint256 out = uint128(z ? d1 : d0);
        if (a == address(0)) {
            m.settle{value: pay}();
        } else {
            m.sync(a);
            _send(a, msg.sender, pay);
            m.settle();
        }
        m.take(b, address(this), out);
        if (toEth) IWETH(weth).deposit{value: out}();
        return "";
    }

    // callback-ul fondurilor de tip V3, oricum s-ar numi (si metricOmmSwapCallback). Token zero = doar cotatie: intoarce sumele prin revert.
    fallback() external payable {
        (int256 d0, int256 d1, bytes memory x) = abi.decode(msg.data[4:], (int256, int256, bytes));
        address t = abi.decode(x, (address));
        if (t == address(0)) assembly {
            mstore(0, d0)
            mstore(32, d1)
            revert(0, 64)
        }
        _send(t, msg.sender, uint256(d0 > 0 ? d0 : d1));
    }

    receive() external payable {}

    function _block() private view returns (uint256) {
        return _w(_get(address(100), abi.encodeWithSelector(0xa3b1b31d)), 0);
    }

    function _get(address p, bytes memory c) private view returns (bytes memory x) {
        bool ok;
        (ok, x) = p.staticcall{gas: 1500000}(c);
        if (!ok) x = "";
    }

    function _w(bytes memory x, uint256 i) private pure returns (uint256 v) {
        if (x.length >= 32 * i + 32) assembly { v := mload(add(add(x, 32), mul(i, 32))) }
    }

    function _bal(address t, address who) private view returns (uint256) {
        (bool ok, bytes memory x) = t.staticcall(abi.encodeWithSignature("balanceOf(address)", who));
        require(ok && x.length >= 32);
        return abi.decode(x, (uint256));
    }

    function _send(address t, address to, uint256 v) private {
        (bool ok, bytes memory x) = t.call(abi.encodeWithSignature("transfer(address,uint256)", to, v));
        require(ok && (x.length == 0 || abi.decode(x, (bool))));
    }

    function _approve(address t, address to, uint256 v) private {
        (bool ok, bytes memory x) = t.call(abi.encodeWithSignature("approve(address,uint256)", to, v));
        require(ok && (x.length == 0 || abi.decode(x, (bool))));
    }
}
