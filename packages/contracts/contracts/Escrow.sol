// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AttestationVerifier} from "./AttestationVerifier.sol";
import {PolicyManager} from "./PolicyManager.sol";
import {HederaTokenAssociation} from "./HederaTokenAssociation.sol";

/// What Escrow calls on BuyerLock.
interface IBuyerLockHold {
    function onLockHeld(bytes32 key, address buyer, uint256 amount) external;
}

/**
 * @title Escrow
 * @notice Holds the seller's USDC for an insured trade until the buyer's UPI payment is proven.
 *
 *  - `lock` (seller): only for a policy PolicyManager created, and only for exactly that policy's trade amount and the
 *    buyer its wallet pass named. Approve this contract on USDC for the amount first.
 *  - `markPaymentStarted` (buyer, once, before the deadline): +15 minutes.
 *  - `release` (buyer or seller): a passed payment_match for this trade (UTR one use) sends the USDC to the buyer and
 *    starts the policy's cover period. If the policy has a lock (`PolicyManager.lockBpsOf`), amount × lockBps ÷ 10000
 *    (rounded down) goes to BuyerLock instead, which pays a claim from it first and gives the rest back later.
 *    Refunds and expiry never create a lock: the seller gets the whole amount back.
 *  - `refundOnMismatch` (buyer only): a signed payment_match with pass = false returns the USDC to the seller and
 *    cancels the policy (fees refunded, cover unreserved).
 *  - `expire` (anyone, after the deadline): the same refund when nothing was released.
 *
 * @dev Keyed by `keccak256(bytes(tradeId))`, the same key as PolicyManager and the verifier.
 */
contract Escrow is Ownable2Step, ReentrancyGuard, HederaTokenAssociation {
    using SafeERC20 for IERC20;

    enum Status {
        None,
        Locked,
        Released,
        Refunded,
        Expired
    }

    struct Trade {
        address seller;
        address buyer;
        uint256 amount;
        uint64 deadline;
        bool paymentStarted;
        Status status;
        bytes32 utrHash;
    }

    uint64 public constant PAYMENT_STARTED_EXTENSION = 15 minutes;
    uint256 private constant BPS = 10_000;

    IERC20 public immutable usdc;
    AttestationVerifier public immutable verifier;
    PolicyManager public immutable policyManager;

    /// The longest payment deadline a seller may set at lock time.
    uint64 public maxPaymentWindow;

    mapping(bytes32 key => Trade) private _trades;

    event Locked(bytes32 indexed key, string tradeId, address indexed seller, address indexed buyer, uint256 amount, uint64 deadline);
    event PaymentStarted(bytes32 indexed key, uint64 newDeadline);
    event Released(bytes32 indexed key, address indexed buyer, uint256 amount, bytes32 utrHash);
    event RefundedOnMismatch(bytes32 indexed key, address indexed seller, uint256 amount);
    event Expired(bytes32 indexed key, address indexed seller, uint256 amount);
    event MaxPaymentWindowSet(uint64 window);

    error ZeroAddress();
    error WrongStatus(Status status);
    error BadDeadline(uint64 deadline, uint64 latest);
    error NotParty(address caller);
    error NotBuyer(address caller);
    error AlreadyStarted();
    error DeadlinePassed(uint64 deadline);
    error DeadlineNotPassed(uint64 deadline);
    error InvalidSettings();

    constructor(IERC20 usdc_, AttestationVerifier verifier_, PolicyManager policyManager_, address owner_, uint64 maxPaymentWindow_)
        Ownable(owner_)
    {
        if (address(usdc_) == address(0) || address(verifier_) == address(0) || address(policyManager_) == address(0)) {
            revert ZeroAddress();
        }
        usdc = usdc_;
        verifier = verifier_;
        policyManager = policyManager_;
        _setMaxPaymentWindow(maxPaymentWindow_);
    }

    function associateUsdc() external onlyOwner {
        _associate(address(usdc));
    }

    function setMaxPaymentWindow(uint64 window) external onlyOwner {
        _setMaxPaymentWindow(window);
    }

    function _setMaxPaymentWindow(uint64 window) private {
        if (window == 0) revert InvalidSettings();
        maxPaymentWindow = window;
        emit MaxPaymentWindowSet(window);
    }

    /// The seller locks exactly the insured trade amount for the policy's buyer, with a payment deadline.
    function lock(string calldata tradeId, address buyer, uint256 amount, uint64 deadline) external nonReentrant {
        bytes32 key = keccak256(bytes(tradeId));
        Trade storage t = _trades[key];
        if (t.status != Status.None) revert WrongStatus(t.status);
        uint64 latest = uint64(block.timestamp) + maxPaymentWindow;
        if (deadline <= block.timestamp || deadline > latest) revert BadDeadline(deadline, latest);

        // PolicyManager checks: policy exists and is unlocked, caller is its seller, buyer and amount are the policy's.
        policyManager.onLocked(key, msg.sender, buyer, amount);

        t.seller = msg.sender;
        t.buyer = buyer;
        t.amount = amount;
        t.deadline = deadline;
        t.status = Status.Locked;
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        emit Locked(key, tradeId, msg.sender, buyer, amount, deadline);
    }

    /// The buyer says the UPI payment is on its way: once, before the deadline, +15 minutes.
    function markPaymentStarted(string calldata tradeId) external {
        bytes32 key = keccak256(bytes(tradeId));
        Trade storage t = _trades[key];
        if (t.status != Status.Locked) revert WrongStatus(t.status);
        if (msg.sender != t.buyer) revert NotBuyer(msg.sender);
        if (t.paymentStarted) revert AlreadyStarted();
        if (block.timestamp > t.deadline) revert DeadlinePassed(t.deadline);
        t.paymentStarted = true;
        t.deadline += PAYMENT_STARTED_EXTENSION;
        emit PaymentStarted(key, t.deadline);
    }

    /// A passed payment_match: the USDC goes to the buyer and the policy's cover period starts.
    function release(string calldata tradeId, AttestationVerifier.Attestation calldata payment, bytes calldata sig)
        external
        nonReentrant
    {
        bytes32 key = keccak256(bytes(tradeId));
        Trade storage t = _trades[key];
        if (t.status != Status.Locked) revert WrongStatus(t.status);
        if (msg.sender != t.buyer && msg.sender != t.seller) revert NotParty(msg.sender);
        bytes32 utrHash = verifier.verifyPayment(key, payment, sig);

        t.status = Status.Released;
        t.utrHash = utrHash;
        // The policy's lock stays back from the buyer and goes to BuyerLock until the claim window ends.
        uint256 locked = t.amount * policyManager.lockBpsOf(key) / BPS;
        uint256 toBuyer = t.amount - locked;
        usdc.safeTransfer(t.buyer, toBuyer);
        if (locked > 0) {
            address buyerLock = address(policyManager.buyerLock());
            usdc.safeTransfer(buyerLock, locked);
            IBuyerLockHold(buyerLock).onLockHeld(key, t.buyer, locked);
        }
        policyManager.onReleased(key, utrHash);
        emit Released(key, t.buyer, toBuyer, utrHash);
    }

    /**
     * A signed payment_match with pass = false: USDC back to the seller, policy cancelled. Only the buyer may refund
     * early: a failed match stays valid for about 30 minutes, so a seller could otherwise refund with an old one after
     * a corrected payment matched, keeping both the rupees and the USDC. The seller waits for `expire` instead.
     */
    function refundOnMismatch(string calldata tradeId, AttestationVerifier.Attestation calldata payment, bytes calldata sig)
        external
        nonReentrant
    {
        bytes32 key = keccak256(bytes(tradeId));
        Trade storage t = _trades[key];
        if (t.status != Status.Locked) revert WrongStatus(t.status);
        if (msg.sender != t.buyer) revert NotBuyer(msg.sender);
        verifier.verifyFailedPayment(key, payment, sig);

        t.status = Status.Refunded;
        usdc.safeTransfer(t.seller, t.amount);
        policyManager.onCancelled(key);
        emit RefundedOnMismatch(key, t.seller, t.amount);
    }

    /// Nothing was released by the deadline: anyone may return the USDC to the seller and cancel the policy.
    function expire(string calldata tradeId) external nonReentrant {
        bytes32 key = keccak256(bytes(tradeId));
        Trade storage t = _trades[key];
        if (t.status != Status.Locked) revert WrongStatus(t.status);
        if (block.timestamp <= t.deadline) revert DeadlineNotPassed(t.deadline);

        t.status = Status.Expired;
        usdc.safeTransfer(t.seller, t.amount);
        policyManager.onCancelled(key);
        emit Expired(key, t.seller, t.amount);
    }

    function getTrade(string calldata tradeId) external view returns (Trade memory) {
        return _trades[keccak256(bytes(tradeId))];
    }
}
