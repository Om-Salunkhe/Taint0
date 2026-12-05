// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PolicyManager} from "./PolicyManager.sol";
import {HederaTokenAssociation} from "./HederaTokenAssociation.sol";

/**
 * @title BuyerLock
 * @notice Holds the part of the trade USDC kept back from the buyer at release, and the buyer's money waiting on a
 *         review (victim or fraud).
 *
 *  - Escrow.release → `onLockHeld`: the policy's lock (trade × lockBps ÷ 10000) arrives here.
 *  - PolicyManager.claim → `onClaim`: pays up to the payout from the lock to the seller; what the claim leaves is held
 *    and a fresh review opens (unless the lock was already forfeited).
 *  - PolicyManager.repay → `onRepaid`: the seller's repayment of the taken lock: held while a review is open, credited
 *    to the buyer otherwise. (Once forfeited, PolicyManager sends it to the pools itself.)
 *  - `releaseLocked` (anyone): after the claim window (endsAt + claimGrace), a lock no claim used goes to the buyer.
 *  - Review: the recovery agent opens one without a claim (`openReview`, once per trade) and proposes a forfeit; the
 *    owner confirms it before the deadline (to the pools) or returns it (to the buyer). After the deadline anyone may
 *    `finalizeReview`, which returns it: not proven means returned.
 *  - The buyer is credited and withdraws (`withdrawBuyer`), so a wallet that can't receive USDC never blocks a claim,
 *    a repayment or a verdict.
 *
 * @dev Keyed by `keccak256(bytes(tradeId))`. Invariant: the USDC held here ≥ `accounted` = Σ locked + Σ held +
 *      Σ buyerOwed. Names on-chain stay neutral (no "scammer"): the buyer's wallet is public.
 */
contract BuyerLock is Ownable2Step, ReentrancyGuard, HederaTokenAssociation {
    using SafeERC20 for IERC20;

    enum Disposition {
        None, // no review
        Pending, // review open until `deadline`: the buyer's money is held
        Returned, // cleared, or not proven in time
        Forfeited // fraud confirmed: the buyer's money goes to the pools
    }

    struct Lock {
        address buyer;
        Disposition state;
        bool reviewOpened; // `openReview` was used for this trade
        uint64 deadline;
        uint256 locked; // the lock no claim has used yet
        uint256 held; // the buyer's money waiting on a verdict
        bytes32 proposal; // evidence hash of a pending forfeit proposal
    }

    IERC20 public immutable usdc;
    PolicyManager public immutable policyManager;

    uint64 public reviewPeriod;
    uint256 public accounted;

    mapping(bytes32 key => Lock) private _locks;
    mapping(address buyer => uint256) public buyerOwed;

    event ReviewPeriodSet(uint64 reviewPeriod);
    event LockHeld(bytes32 indexed key, address indexed buyer, uint256 amount);
    event LockUsed(bytes32 indexed key, address indexed seller, uint256 amount);
    event LockReleased(bytes32 indexed key, address indexed buyer, uint256 amount);
    event LockRepaid(bytes32 indexed key, address indexed buyer, uint256 amount);
    event ReviewOpened(bytes32 indexed key, bytes32 evidenceHash, uint64 deadline);
    event ForfeitProposed(bytes32 indexed key, bytes32 evidenceHash);
    event ReviewDecided(bytes32 indexed key, Disposition result, uint256 amount);
    event BuyerCredited(bytes32 indexed key, address indexed buyer, uint256 amount);
    event BuyerWithdrawn(address indexed buyer, address indexed to, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error InvalidSettings();
    error NotEscrow(address caller);
    error NotPolicyManager(address caller);
    error NotRecoveryAgent(address caller);
    error AlreadyHeld(bytes32 key);
    error Unbacked(uint256 tokenBalance, uint256 required);
    error WrongPolicyStatus(PolicyManager.Status status);
    error WrongState(Disposition state);
    error NotReleasable(uint256 releasableAt);
    error ClaimWindowClosed(uint256 lastClaimTime);
    error NothingLocked();
    error ReviewAlreadyUsed();
    error NoEvidence();
    error NoProposal();
    error DeadlinePassed(uint64 deadline);
    error DeadlineNotPassed(uint64 deadline);

    modifier onlyPolicyManager() {
        if (msg.sender != address(policyManager)) revert NotPolicyManager(msg.sender);
        _;
    }

    modifier onlyRecoveryAgent() {
        if (msg.sender != policyManager.recoveryAgent()) revert NotRecoveryAgent(msg.sender);
        _;
    }

    constructor(IERC20 usdc_, PolicyManager policyManager_, address owner_, uint64 reviewPeriod_) Ownable(owner_) {
        if (address(usdc_) == address(0) || address(policyManager_) == address(0)) revert ZeroAddress();
        usdc = usdc_;
        policyManager = policyManager_;
        _setReviewPeriod(reviewPeriod_);
    }

    // ---------------------------------------------------------------- team

    function associateUsdc() external onlyOwner {
        _associate(address(usdc));
    }

    /// Applies to reviews opened from now on.
    function setReviewPeriod(uint64 seconds_) external onlyOwner {
        _setReviewPeriod(seconds_);
    }

    function _setReviewPeriod(uint64 seconds_) private {
        if (seconds_ == 0) revert InvalidSettings();
        reviewPeriod = seconds_;
        emit ReviewPeriodSet(seconds_);
    }

    // ---------------------------------------------------------------- Escrow and PolicyManager hooks

    /// Escrow.release: the lock (already sent here) is held for `buyer`.
    function onLockHeld(bytes32 key, address buyer, uint256 amount) external {
        if (msg.sender != policyManager.escrow()) revert NotEscrow(msg.sender);
        Lock storage l = _locks[key];
        if (l.buyer != address(0)) revert AlreadyHeld(key);
        if (buyer == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        l.buyer = buyer;
        l.locked = amount;
        _addAccounted(amount);
        emit LockHeld(key, buyer, amount);
    }

    /**
     * PolicyManager.claim: pays up to `amount` of the lock to the seller and holds the rest; opens a fresh review
     * (a freeze is new evidence), even after an earlier `Returned`. After `Forfeited` the lock is already in the
     * pools: returns 0 and opens nothing.
     */
    function onClaim(bytes32 key, address seller, uint256 amount) external onlyPolicyManager returns (uint256 used) {
        Lock storage l = _locks[key];
        if (l.state == Disposition.Forfeited) return 0;
        uint256 avail = l.locked;
        used = amount < avail ? amount : avail;
        l.locked = 0;
        l.held += avail - used;
        if (used > 0) {
            accounted -= used;
            usdc.safeTransfer(seller, used);
            emit LockUsed(key, seller, used);
        }
        _openReview(l, key, 0);
    }

    /// PolicyManager.repay: the seller's repayment of the taken lock (already sent here), held or credited by verdict.
    function onRepaid(bytes32 key, uint256 amount) external onlyPolicyManager {
        Lock storage l = _locks[key];
        if (l.state == Disposition.Forfeited) revert WrongState(l.state);
        _addAccounted(amount);
        emit LockRepaid(key, l.buyer, amount);
        if (l.state == Disposition.Pending) l.held += amount;
        else _credit(key, l.buyer, amount);
    }

    // ---------------------------------------------------------------- release

    /// After the claim window, an unused lock goes to the buyer, once. Not while a review is open or after a forfeit.
    function releaseLocked(string calldata tradeId) external nonReentrant {
        bytes32 key = keccak256(bytes(tradeId));
        Lock storage l = _locks[key];
        PolicyManager.Policy memory p = policyManager.getPolicyByKey(key);
        if (p.status != PolicyManager.Status.Active && p.status != PolicyManager.Status.Closed) revert WrongPolicyStatus(p.status);
        uint256 lastClaimTime = uint256(p.endsAt) + policyManager.claimGrace();
        if (block.timestamp <= lastClaimTime) revert NotReleasable(lastClaimTime + 1);
        if (l.state == Disposition.Pending || l.state == Disposition.Forfeited) revert WrongState(l.state);
        uint256 amount = l.locked;
        if (amount == 0) revert NothingLocked();
        l.locked = 0;
        accounted -= amount;
        usdc.safeTransfer(l.buyer, amount);
        emit LockReleased(key, l.buyer, amount);
    }

    // ---------------------------------------------------------------- review

    /// The recovery agent opens a review with no claim: once per trade, while the lock is held and claimable.
    function openReview(string calldata tradeId, bytes32 evidenceHash) external onlyRecoveryAgent {
        bytes32 key = keccak256(bytes(tradeId));
        Lock storage l = _locks[key];
        if (evidenceHash == 0) revert NoEvidence();
        if (l.reviewOpened) revert ReviewAlreadyUsed();
        if (l.locked == 0) revert NothingLocked();
        if (l.state != Disposition.None) revert WrongState(l.state);
        PolicyManager.Policy memory p = policyManager.getPolicyByKey(key);
        if (p.status != PolicyManager.Status.Active) revert WrongPolicyStatus(p.status);
        uint256 lastClaimTime = uint256(p.endsAt) + policyManager.claimGrace();
        if (block.timestamp > lastClaimTime) revert ClaimWindowClosed(lastClaimTime);
        l.reviewOpened = true;
        _openReview(l, key, evidenceHash);
    }

    /// The recovery agent proposes a forfeit, with the evidence pack's hash. The evidence stays off-chain.
    function proposeForfeit(string calldata tradeId, bytes32 evidenceHash) external onlyRecoveryAgent {
        bytes32 key = keccak256(bytes(tradeId));
        Lock storage l = _locks[key];
        if (evidenceHash == 0) revert NoEvidence();
        if (l.state != Disposition.Pending) revert WrongState(l.state);
        if (block.timestamp > l.deadline) revert DeadlinePassed(l.deadline);
        l.proposal = evidenceHash;
        emit ForfeitProposed(key, evidenceHash);
    }

    /// The owner confirms a proposed forfeit before the deadline: everything held and any unused lock go to the pools.
    function confirmForfeit(string calldata tradeId) external onlyOwner nonReentrant {
        bytes32 key = keccak256(bytes(tradeId));
        Lock storage l = _locks[key];
        if (l.state != Disposition.Pending) revert WrongState(l.state);
        if (l.proposal == 0) revert NoProposal();
        if (block.timestamp > l.deadline) revert DeadlinePassed(l.deadline);
        l.state = Disposition.Forfeited;
        l.proposal = 0;
        uint256 amount = l.locked + l.held;
        l.locked = 0;
        l.held = 0;
        if (amount > 0) {
            accounted -= amount;
            usdc.safeTransfer(address(policyManager), amount);
            policyManager.onForfeit(key, amount);
        }
        emit ReviewDecided(key, Disposition.Forfeited, amount);
    }

    /// The owner clears the buyer at any time during the review.
    function confirmReturn(string calldata tradeId) external onlyOwner {
        bytes32 key = keccak256(bytes(tradeId));
        Lock storage l = _locks[key];
        if (l.state != Disposition.Pending) revert WrongState(l.state);
        _return(l, key);
    }

    /// After the deadline anyone may close the review as returned, even with a proposal waiting.
    function finalizeReview(string calldata tradeId) external {
        bytes32 key = keccak256(bytes(tradeId));
        Lock storage l = _locks[key];
        if (l.state != Disposition.Pending) revert WrongState(l.state);
        if (block.timestamp <= l.deadline) revert DeadlineNotPassed(l.deadline);
        _return(l, key);
    }

    /// The buyer takes what it is owed, to any wallet.
    function withdrawBuyer(address to) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        uint256 amount = buyerOwed[msg.sender];
        if (amount == 0) revert ZeroAmount();
        buyerOwed[msg.sender] = 0;
        accounted -= amount;
        usdc.safeTransfer(to, amount);
        emit BuyerWithdrawn(msg.sender, to, amount);
    }

    function _openReview(Lock storage l, bytes32 key, bytes32 evidenceHash) private {
        l.state = Disposition.Pending;
        l.proposal = 0;
        l.deadline = uint64(block.timestamp) + reviewPeriod;
        emit ReviewOpened(key, evidenceHash, l.deadline);
    }

    /// Returned: what is held is credited to the buyer. An unused lock stays for `releaseLocked` (or a later claim).
    function _return(Lock storage l, bytes32 key) private {
        l.state = Disposition.Returned;
        l.proposal = 0;
        uint256 amount = l.held;
        l.held = 0;
        _credit(key, l.buyer, amount);
        emit ReviewDecided(key, Disposition.Returned, amount);
    }

    function _credit(bytes32 key, address buyer, uint256 amount) private {
        if (amount == 0) return;
        buyerOwed[buyer] += amount;
        emit BuyerCredited(key, buyer, amount);
    }

    function _addAccounted(uint256 amount) private {
        uint256 required = accounted + amount;
        uint256 tokenBalance = usdc.balanceOf(address(this));
        if (tokenBalance < required) revert Unbacked(tokenBalance, required);
        accounted = required;
    }

    // ---------------------------------------------------------------- views

    function isForfeited(bytes32 key) external view returns (bool) {
        return _locks[key].state == Disposition.Forfeited;
    }

    function reviewOf(string calldata tradeId) external view returns (Disposition state, uint64 deadline, bytes32 proposedEvidence) {
        Lock storage l = _locks[keccak256(bytes(tradeId))];
        return (l.state, l.deadline, l.proposal);
    }

    /// The buyer's money waiting on a verdict.
    function heldOf(bytes32 key) external view returns (uint256) {
        return _locks[key].held;
    }

    /// The unused lock (0 once used, released or forfeited) and the first second `releaseLocked` may run (0 before
    /// the escrow release).
    function lockedOf(string calldata tradeId) external view returns (uint256 amount, uint64 releasableAt) {
        bytes32 key = keccak256(bytes(tradeId));
        PolicyManager.Policy memory p = policyManager.getPolicyByKey(key);
        amount = _locks[key].locked;
        if (p.endsAt != 0) releasableAt = p.endsAt + policyManager.claimGrace() + 1;
    }

    function getLock(bytes32 key) external view returns (Lock memory) {
        return _locks[key];
    }
}
