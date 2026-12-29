// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {TransientSlot} from "@openzeppelin/contracts/utils/TransientSlot.sol";
import {IAavePool, IFlashLoanSimpleReceiver, IPoolAddressesProvider} from "../interfaces/IAaveV3.sol";

interface IMorpho {
    function flashLoan(address token, uint256 assets, bytes calldata data) external;
}

interface IBalancerV3Vault {
    function unlock(bytes calldata data) external returns (bytes memory);
    function sendTo(IERC20 token, address to, uint256 amount) external;
    function settle(IERC20 token, uint256 amountHint) external returns (uint256 credit);
}

interface IUniswapV4PoolManager {
    function unlock(bytes calldata data) external returns (bytes memory);
    function take(address currency, address to, uint256 amount) external;
    function sync(address currency) external;
    function settle() external payable returns (uint256);
}

/// @notice PROTOTIP DE CERCETARE, nu este folosit de motor. Aceleasi garantii ca AaveFlashLoan, dar cu mai multi imprumutatori:
/// trei fara comision (Morpho, Balancer V3, Uniswap V4) si Aave V3 ca rezerva. Adresele sunt fixate la publicare.
/// Un callback este acceptat numai de la imprumutatorul cerut, numai pentru imprumutul pornit de noi in aceeasi
/// tranzactie si o singura data.
abstract contract FlashLoans is IFlashLoanSimpleReceiver {
    using SafeERC20 for IERC20;
    using TransientSlot for *;

    enum Lender {
        Aave,
        Morpho,
        BalancerV3,
        UniswapV4
    }

    struct Lenders {
        address addressesProvider;
        address morpho;
        address balancerV3;
        address uniswapV4;
    }

    bytes32 private constant ACTIVE_LOAN = keccak256("zyp.arbitrage.active-loan");
    bytes32 private constant ACTIVE_ASSET = keccak256("zyp.arbitrage.active-asset");
    bytes32 private constant PREMIUM = keccak256("zyp.arbitrage.premium");

    IAavePool public immutable POOL;
    IMorpho public immutable MORPHO;
    IBalancerV3Vault public immutable BALANCER_V3;
    IUniswapV4PoolManager public immutable UNISWAP_V4;

    error CallerNotLender(address caller);
    error InitiatorNotSelf(address initiator);
    error UnexpectedLoan();
    error LoanNotExecuted();
    error LoanNotRepaid(uint256 left);
    error InvalidLender(address lender);

    constructor(Lenders memory l) {
        if (l.addressesProvider.code.length == 0) revert InvalidLender(l.addressesProvider);
        address pool = IPoolAddressesProvider(l.addressesProvider).getPool();
        if (pool.code.length == 0) revert InvalidLender(pool);
        if (l.morpho.code.length == 0) revert InvalidLender(l.morpho);
        if (l.balancerV3.code.length == 0) revert InvalidLender(l.balancerV3);
        if (l.uniswapV4.code.length == 0) revert InvalidLender(l.uniswapV4);
        POOL = IAavePool(pool);
        MORPHO = IMorpho(l.morpho);
        BALANCER_V3 = IBalancerV3Vault(l.balancerV3);
        UNISWAP_V4 = IUniswapV4PoolManager(l.uniswapV4);
    }

    function _borrow(Lender lender, address asset, uint256 amount, bytes memory params)
        internal
        returns (uint256 premium)
    {
        ACTIVE_LOAN.asBytes32().tstore(keccak256(abi.encode(lender, asset, amount, params)));
        address spender;
        if (lender == Lender.Morpho) {
            ACTIVE_ASSET.asAddress().tstore(asset); // Morpho nu spune in callback ce token a trimis
            MORPHO.flashLoan(asset, amount, params);
            spender = address(MORPHO);
        } else if (lender == Lender.BalancerV3) {
            BALANCER_V3.unlock(abi.encodeCall(this.onBalancerUnlock, (asset, amount, params)));
        } else if (lender == Lender.UniswapV4) {
            UNISWAP_V4.unlock(bytes.concat(abi.encode(asset, amount), params));
        } else {
            POOL.flashLoanSimple(address(this), asset, amount, params, 0);
            premium = PREMIUM.asUint256().tload();
            spender = address(POOL);
        }
        if (ACTIVE_LOAN.asBytes32().tload() != 0) revert LoanNotExecuted(); // callback-ul nu a rulat
        if (spender != address(0)) {
            uint256 left = IERC20(asset).allowance(address(this), spender);
            if (left != 0) revert LoanNotRepaid(left); // imprumutatorul ia exact cat i-am aprobat
        }
    }

    // ---------- callback-uri ----------

    function executeOperation(
        address asset,
        uint256 amount,
        uint256 premium,
        address initiator,
        bytes calldata params
    ) external override returns (bool) {
        if (msg.sender != address(POOL)) revert CallerNotLender(msg.sender);
        if (initiator != address(this)) revert InitiatorNotSelf(initiator);
        _consume(Lender.Aave, asset, amount, params);
        PREMIUM.asUint256().tstore(premium);
        _onFlashLoan(asset, amount, premium, params);
        IERC20(asset).forceApprove(address(POOL), amount + premium);
        return true;
    }

    /// @dev Morpho apeleaza mereu contractul care a cerut imprumutul, deci nu exista initiator de verificat.
    function onMorphoFlashLoan(uint256 amount, bytes calldata params) external {
        if (msg.sender != address(MORPHO)) revert CallerNotLender(msg.sender);
        address asset = ACTIVE_ASSET.asAddress().tload();
        _consume(Lender.Morpho, asset, amount, params);
        _onFlashLoan(asset, amount, 0, params);
        IERC20(asset).forceApprove(address(MORPHO), amount);
    }

    /// @dev Vault-ul Balancer V3 apeleaza inapoi functia al carei selector i l-am dat noi in unlock.
    function onBalancerUnlock(address asset, uint256 amount, bytes calldata params) external {
        if (msg.sender != address(BALANCER_V3)) revert CallerNotLender(msg.sender);
        _consume(Lender.BalancerV3, asset, amount, params);
        BALANCER_V3.sendTo(IERC20(asset), address(this), amount);
        _onFlashLoan(asset, amount, 0, params);
        IERC20(asset).safeTransfer(address(BALANCER_V3), amount);
        BALANCER_V3.settle(IERC20(asset), amount); // fara ea, unlock se anuleaza cu BalanceNotSettled
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(UNISWAP_V4)) revert CallerNotLender(msg.sender);
        (address asset, uint256 amount) = abi.decode(data[:64], (address, uint256));
        bytes calldata params = data[64:];
        _consume(Lender.UniswapV4, asset, amount, params);
        UNISWAP_V4.take(asset, address(this), amount);
        _onFlashLoan(asset, amount, 0, params);
        UNISWAP_V4.sync(asset);
        IERC20(asset).safeTransfer(address(UNISWAP_V4), amount);
        UNISWAP_V4.settle();
        return "";
    }

    function _consume(Lender lender, address asset, uint256 amount, bytes calldata params) private {
        bytes32 active = ACTIVE_LOAN.asBytes32().tload();
        if (active == 0 || active != keccak256(abi.encode(lender, asset, amount, params))) revert UnexpectedLoan();
        ACTIVE_LOAN.asBytes32().tstore(0);
    }

    /// @dev Trebuie sa lase in contract cel putin suma imprumutata plus comisionul, altfel sa anuleze tranzactia.
    function _onFlashLoan(address asset, uint256 amount, uint256 premium, bytes calldata params) internal virtual;
}
