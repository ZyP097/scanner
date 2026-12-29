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

/// DOAR SIMULARE. Nu este publicat pe nicio retea: serverul il ruleaza temporar prin eth_call,
/// cu ETH fictiv, si arunca totul la final. Asa vedem ce ar da tranzactia reala, inclusiv gasul
/// si eventualele taxe ascunse ale tokenului.
contract Sim {
    uint160 private constant MIN = 4295128740;
    uint160 private constant MAX = 1461446703485210103287273052203988822378723970341;

    // d[0] = numarul total de sume; apoi, pentru fiecare traseu:
    // nr. schimburi | schimburi pregatitoare<<8, cate 4 cuvinte pe schimb (tip | fee<<8 | spacing<<40, fond, token intrare, token iesire), nr. sume, sumele
    // Schimburile pregatitoare aduc doar tokenul de pornire (de ex. ETH -> USDC) si nu intra in calcul.
    // raspuns, pentru fiecare suma, 6 cuvinte: cat iese, gasul, cu cat s-a pornit si cat a iesit din primele 3 schimburi (0 daca a esuat)
    function run(address weth, uint256[] calldata d) external returns (uint256[] memory r) {
        r = new uint256[](d[0] * 6);
        uint256 i = 1;
        uint256 o;
        while (i < d.length) {
            uint256 pre = d[i] >> 8;
            uint256 len = uint8(d[i]) * 4;
            uint256[] calldata hops = d[i + 1:i + 1 + len];
            i += 1 + len;
            uint256 n = d[i++];
            for (uint256 k; k < n; k++) {
                try this.one{gas: 1200000}(weth, hops, d[i + k], pre * 4) {} catch (bytes memory b) {
                    if (b.length == 192) {
                        uint256[6] memory q = abi.decode(b, (uint256[6]));
                        for (uint256 j; j < 6; j++) r[o + j] = q[j];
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
        uint256[6] memory q;
        q[1] = gasleft();
        q[2] = amount;
        for (uint256 i; i < h.length; i += 4) {
            if (i == pre) (q[1], q[2]) = (gasleft(), amount);
            amount = _hop(weth, h[i], address(uint160(h[i + 1])), address(uint160(h[i + 2])), address(uint160(h[i + 3])), amount);
            if (i >= pre && i < pre + 12) q[3 + (i - pre) / 4] = amount;
        }
        q[1] -= gasleft();
        q[0] = amount;
        assembly {
            revert(q, 192)
        }
    }

    function _hop(address weth, uint256 w, address pool, address a, address b, uint256 amount) private returns (uint256) {
        uint256 kind = uint8(w);
        uint256 before = _bal(b, address(this));
        bool z = a < b;
        if (kind == 1) {
            IV3(pool).swap(address(this), z, int256(amount), z ? MIN : MAX, abi.encode(a));
        } else if (kind == 3) {
            IManager(pool).unlock(abi.encode(weth, uint24(w >> 8), int24(uint24(w >> 40)), a, b, amount));
        } else {
            _send(a, pool, amount);
            (bool ok, bytes memory q) = pool.staticcall(abi.encodeWithSignature("getReserves()"));
            require(ok && q.length >= 64);
            (uint256 rIn, uint256 rOut) = abi.decode(q, (uint256, uint256));
            if (!z) (rIn, rOut) = (rOut, rIn);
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

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        (address weth, uint24 fee, int24 spacing, address a, address b, uint256 amount) =
            abi.decode(data, (address, uint24, int24, address, address, uint256));
        IManager m = IManager(msg.sender);
        if (a == weth) {
            IWETH(weth).withdraw(amount);
            a = address(0);
        }
        bool toEth = b == weth;
        if (toEth) b = address(0);
        bool z = a < b;
        int256 d = m.swap(Key(z ? a : b, z ? b : a, fee, spacing, address(0)), Params(z, -int256(amount), z ? MIN : MAX), "");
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

    // callback-ul fondurilor de tip V3, oricum s-ar numi: uniswapV3SwapCallback, pancakeV3SwapCallback, algebraSwapCallback
    fallback() external payable {
        (int256 d0, int256 d1, bytes memory x) = abi.decode(msg.data[4:], (int256, int256, bytes));
        _send(abi.decode(x, (address)), msg.sender, uint256(d0 > 0 ? d0 : d1));
    }

    receive() external payable {}

    function _bal(address t, address who) private view returns (uint256) {
        (bool ok, bytes memory q) = t.staticcall(abi.encodeWithSignature("balanceOf(address)", who));
        require(ok && q.length >= 32);
        return abi.decode(q, (uint256));
    }

    function _send(address t, address to, uint256 v) private {
        (bool ok, bytes memory q) = t.call(abi.encodeWithSignature("transfer(address,uint256)", to, v));
        require(ok && (q.length == 0 || abi.decode(q, (bool))));
    }
}
