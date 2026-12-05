// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {HederaTokenAssociation} from "./HederaTokenAssociation.sol";

/**
 * @title InsurancePool
 * @notice One insurer's capital (Sentinel, Vanguard or Alpha each get their own deployment), owned by the team.
 *
 *         - The team deposits and withdraws; it can only withdraw USDC no open policy has reserved.
 *         - The team sets the limits; agents read them (`limits()`) and never set them.
 *         - PolicyManager reserves this pool's share of each policy's cover, frees it, pays claims from it, and returns
 *           repayments and pool fees to it.
 *
 * @dev Accounting in USDC base units (6 decimals):
 *      - `balance`: USDC this pool counts as its own (deposits + fees + repayments − payouts − withdrawals). The real
 *        token balance is at least this; USDC sent here directly is ignored. Forfeited buyer locks also add to it.
 *      - `reserved`: cover promised to open policies. Always ≤ `balance`. Utilization U = reserved ÷ balance.
 *      - `receivable`: claims paid out that sellers still owe back (written off → loss).
 */
contract InsurancePool is Ownable2Step, ReentrancyGuard, HederaTokenAssociation {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdc;
    /// The insurer agent this pool backs (its margins go to this wallet; informational here).
    address public immutable insurer;
    /// The only contract that can reserve, unreserve, pay and book fees and repayments.
    address public policyManager;

    uint256 public balance;
    uint256 public reserved;
    uint256 public receivable;
    mapping(bytes32 policyKey => uint256 amount) public reservedOf;

    /// Team guardrails: max total reserved, max reserve per policy, and the stop line (max utilization, percent).
    uint256 public maxTotal;
    uint256 public maxPerTrade;
    uint16 public stopLinePct;

    event PolicyManagerSet(address indexed policyManager);
    event LimitsUpdated(uint256 maxTotal, uint256 maxPerTrade, uint16 stopLinePct);
    event Deposited(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event Reserved(bytes32 indexed policyKey, uint256 amount, uint256 reserved, uint256 balance);
    event Unreserved(bytes32 indexed policyKey, uint256 amount, uint256 reserved);
    event FeeReceived(bytes32 indexed policyKey, uint256 amount);
    event Paid(bytes32 indexed policyKey, address indexed to, uint256 amount);
    event RepaymentReceived(uint256 amount, uint256 receivable);
    event WrittenOff(uint256 amount, uint256 receivable);
    event ForfeitReceived(bytes32 indexed key, uint256 amount);

    error NotPolicyManager(address caller);
    error ZeroAddress();
    error ZeroAmount();
    error InvalidLimits();
    error AlreadyReserved(bytes32 policyKey);
    error AbovePerTradeLimit(uint256 amount, uint256 maxPerTrade);
    error AboveTotalLimit(uint256 reserved, uint256 maxTotal);
    error AboveStopLine(uint256 reserved, uint256 balance, uint16 stopLinePct);
    error InsufficientFree(uint256 requested, uint256 free);
    error AboveReserved(uint256 amount, uint256 reservedForPolicy);
    error UnbackedAmount(uint256 tokenBalance, uint256 required);

    modifier onlyPolicyManager() {
        if (msg.sender != policyManager) revert NotPolicyManager(msg.sender);
        _;
    }

    constructor(IERC20 usdc_, address insurer_, address owner_, uint256 maxTotal_, uint256 maxPerTrade_, uint16 stopLinePct_)
        Ownable(owner_)
    {
        if (address(usdc_) == address(0) || insurer_ == address(0)) revert ZeroAddress();
        usdc = usdc_;
        insurer = insurer_;
        _setLimits(maxTotal_, maxPerTrade_, stopLinePct_);
    }

    // ---------------------------------------------------------------- team

    /// Associates the pool with USDC on Hedera. Call once after deploy, with a fixed gas limit.
    function associateUsdc() external onlyOwner {
        _associate(address(usdc));
    }

    function setPolicyManager(address policyManager_) external onlyOwner {
        if (policyManager_ == address(0)) revert ZeroAddress();
        policyManager = policyManager_;
        emit PolicyManagerSet(policyManager_);
    }

    /// Applies to new reservations; open policies keep theirs.
    function setLimits(uint256 maxTotal_, uint256 maxPerTrade_, uint16 stopLinePct_) external onlyOwner {
        _setLimits(maxTotal_, maxPerTrade_, stopLinePct_);
    }

    function _setLimits(uint256 maxTotal_, uint256 maxPerTrade_, uint16 stopLinePct_) private {
        if (maxTotal_ == 0 || maxPerTrade_ == 0 || stopLinePct_ == 0 || stopLinePct_ > 100) revert InvalidLimits();
        maxTotal = maxTotal_;
        maxPerTrade = maxPerTrade_;
        stopLinePct = stopLinePct_;
        emit LimitsUpdated(maxTotal_, maxPerTrade_, stopLinePct_);
    }

    /// Adds capital. The owner approves the pool on USDC first.
    function deposit(uint256 amount) external onlyOwner nonReentrant {
        if (amount == 0) revert ZeroAmount();
        balance += amount;
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(msg.sender, amount);
    }

    /// Takes out capital that no open policy has reserved.
    function withdraw(uint256 amount, address to) external onlyOwner nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (to == address(0)) revert ZeroAddress();
        uint256 free = balance - reserved;
        if (amount > free) revert InsufficientFree(amount, free);
        balance -= amount;
        usdc.safeTransfer(to, amount);
        emit Withdrawn(to, amount);
    }

    // ---------------------------------------------------------------- PolicyManager

    /// Reserves this pool's share of a policy's cover, inside the team's limits.
    function reserve(bytes32 policyKey, uint256 amount) external onlyPolicyManager {
        if (amount == 0) revert ZeroAmount();
        if (reservedOf[policyKey] != 0) revert AlreadyReserved(policyKey);
        if (amount > maxPerTrade) revert AbovePerTradeLimit(amount, maxPerTrade);
        uint256 next = reserved + amount;
        if (next > maxTotal) revert AboveTotalLimit(next, maxTotal);
        if (next * 100 > balance * stopLinePct) revert AboveStopLine(next, balance, stopLinePct);
        reserved = next;
        reservedOf[policyKey] = amount;
        emit Reserved(policyKey, amount, next, balance);
    }

    /// Frees whatever a policy still has reserved (cancelled, refunded, expired, closed without claim).
    function unreserve(bytes32 policyKey) external onlyPolicyManager {
        _unreserve(policyKey);
    }

    function _unreserve(bytes32 policyKey) private {
        uint256 amount = reservedOf[policyKey];
        if (amount == 0) return;
        reservedOf[policyKey] = 0;
        reserved -= amount;
        emit Unreserved(policyKey, amount, reserved);
    }

    /// Counts a pool fee PolicyManager has already sent here. Refused unless the USDC is really here.
    function receiveFee(bytes32 policyKey, uint256 amount) external onlyPolicyManager {
        if (amount == 0) return;
        _requireBacked(amount);
        balance += amount;
        emit FeeReceived(policyKey, amount);
    }

    /**
     * @notice Pays this pool's part of a claim to the seller, out of the policy's reservation, frees the rest of the
     *         reservation, and books the payout as owed back (`receivable`).
     */
    function pay(bytes32 policyKey, address to, uint256 amount) external onlyPolicyManager nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        uint256 r = reservedOf[policyKey];
        if (amount > r) revert AboveReserved(amount, r);
        _unreserve(policyKey);
        if (amount == 0) return;
        balance -= amount;
        receivable += amount;
        usdc.safeTransfer(to, amount);
        emit Paid(policyKey, to, amount);
    }

    /// Counts a repayment PolicyManager has already sent here. Refused unless the USDC is really here.
    function receiveRepayment(uint256 amount) external onlyPolicyManager {
        if (amount == 0) return;
        _requireBacked(amount);
        balance += amount;
        receivable -= amount;
        emit RepaymentReceived(amount, receivable);
    }

    /// Counts a forfeited buyer lock PolicyManager has already sent here. It was never paid out by this pool, so it
    /// raises `balance` and leaves `receivable` alone. Refused unless the USDC is really here.
    function receiveForfeit(bytes32 policyKey, uint256 amount) external onlyPolicyManager {
        if (amount == 0) return;
        _requireBacked(amount);
        balance += amount;
        emit ForfeitReceived(policyKey, amount);
    }

    /// A written-off debt: the loss stays with the pool (its balance already dropped at payout).
    function writeOff(uint256 amount) external onlyPolicyManager {
        if (amount == 0) return;
        receivable -= amount;
        emit WrittenOff(amount, receivable);
    }

    function _requireBacked(uint256 amount) private view {
        uint256 required = balance + amount;
        uint256 tokenBalance = usdc.balanceOf(address(this));
        if (tokenBalance < required) revert UnbackedAmount(tokenBalance, required);
    }

    // ---------------------------------------------------------------- views

    /// Exactly what the agents read (apps/agents/src/chain.ts): pool use U = reserved ÷ balance.
    function getPoolMetrics() external view returns (uint256, uint256) {
        return (balance, reserved);
    }

    /// The team's limits, for the agents' pricing and cover choice.
    function limits() external view returns (uint256, uint256, uint16) {
        return (maxTotal, maxPerTrade, stopLinePct);
    }

    /// How much more cover this pool could reserve right now, after every limit.
    function availableToReserve() external view returns (uint256 room) {
        uint256 byStopLine = balance * stopLinePct / 100;
        uint256 cap = byStopLine < maxTotal ? byStopLine : maxTotal;
        room = cap > reserved ? cap - reserved : 0;
        if (room > maxPerTrade) room = maxPerTrade;
    }
}
