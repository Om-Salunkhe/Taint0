// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AttestationVerifier} from "./AttestationVerifier.sol";
import {InsurancePool} from "./InsurancePool.sol";
import {HederaTokenAssociation} from "./HederaTokenAssociation.sol";

/// What PolicyManager calls on BuyerLock.
interface IBuyerLock {
    function onClaim(bytes32 key, address seller, uint256 amount) external returns (uint256 used);
    function onRepaid(bytes32 key, uint256 amount) external;
    function isForfeited(bytes32 key) external view returns (bool);
}

/**
 * @title PolicyManager
 * @notice Insured trades with several competing insurers (Sentinel, Vanguard, Alpha) sharing one policy.
 *
 *  1. `createPolicy` (seller): every insurer's signed quote (a menu of offers) is checked, the seller's picks must
 *     add up to 100%, the buyer's wallet pass is consumed, each insurer's pool reserves its share of the cover, and the
 *     fees are pulled from the seller and HELD here.
 *  2. Escrow.lock → `onLocked`: the escrowed amount and buyer must be exactly the policy's.
 *  3. Escrow.release → `onReleased`: the cover period starts and the held fees are paid out: each insurer's margin is
 *     credited for it to withdraw (`withdrawMargin`), the rest goes to its pool. Escrow.refundOnMismatch / expire → `onCancelled`: fees back to the seller.
 *  4. `claim` (seller or recovery agent): a verified HoldAttestation naming the trade's UTR, dated in the cover period,
 *     pays min(amount held, cover): first from the buyer's lock (BuyerLock), the rest from the pools by share, and
 *     records the whole payout as the seller's debt.
 *  5. `repay` (seller) pays back its claimed policies oldest first; within a policy the buyer's taken lock first, then
 *     the pools pro rata to what they are still owed. `writeOff` (recovery agent proposes, owner confirms) clears what
 *     one policy still owes. With no claim, anyone may `close` after the cover period (+ claim grace).
 *
 *  Buyer lock: each offer signs a `lockBps`; the policy takes the highest among its picks (`lockBpsOf`). Escrow keeps
 *  that part of the trade USDC back at release and BuyerLock holds it until the claim window ends. `lockBps = 0`
 *  behaves exactly as before.
 *
 * @dev Quotes are EIP-712 under { name: "TaintZero Quote", version: "1", chainId, verifyingContract: this }.
 *      Amounts are USDC base units (6 decimals). Policies are keyed by `keccak256(bytes(tradeId))`.
 *      Review fixes vs the plan draft: the quote signs `seller` and `tradePaise` (no unsigned rupee amount, no quote
 *      squatting); fees are held until release (refundable); Escrow must lock exactly the policy's amount for the
 *      pass's buyer; unlocked policies can be cancelled after `lockWindow`; the cover period starts at release; hold
 *      dates compare by IST day; per-offer fees stay within 0.1%–10% on-chain.
 */
contract PolicyManager is EIP712, Ownable2Step, ReentrancyGuard, HederaTokenAssociation {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------- types

    /// One cover level an insurer offers. Field order and types are part of the signature.
    struct Offer {
        uint16 coverPct; // cover as percent of the trade amount (≤ 150)
        uint32 feeBps; // fee in bps of the trade amount for the whole cover at this level
        uint32 shareBps; // largest share of this level's cover the insurer will take
        uint32 startRateBps; // the insurer's starting rate before its adjustment (informational)
        uint16 lockBps; // part of the trade USDC kept back from the buyer at release, in bps (≤ maxLockBps)
    }

    /// An insurer's signed menu for one trade and one seller.
    struct Quote {
        string tradeId;
        address insurer;
        address seller;
        uint64 tradeMicroUsdc;
        uint64 tradePaise;
        uint64 expiresAt;
        Offer[] offers;
    }

    /// The offer the seller takes from one insurer's quote, and the share of the cover that insurer carries.
    struct Pick {
        Quote quote;
        bytes signature;
        uint8 offerIndex;
        uint32 takeShareBps;
    }

    enum Status {
        None,
        Created, // fees held, cover reserved, waiting for the escrow lock
        Locked, // trade USDC in escrow, waiting for the UPI payment
        Active, // released: cover period running
        Claimed, // a hold was paid
        Closed, // cover period ended with no claim
        Cancelled // never locked, refunded or expired: fees returned, cover unreserved
    }

    /// Why a pick is refused. `None` means it would be accepted.
    enum PickError {
        None,
        NotRegistered,
        WrongTrade,
        WrongSeller,
        AmountsDiffer,
        Expired,
        TooManyOffers,
        BadOfferIndex,
        CoverMismatch,
        BadShare,
        FeeOutOfBand,
        BadSignature,
        DuplicateInsurer,
        LockTooHigh
    }

    struct Policy {
        address seller;
        address buyer;
        uint64 tradeMicroUsdc;
        uint64 tradePaise;
        uint16 coverPct;
        Status status;
        bool writtenOff;
        uint64 coverDuration;
        uint64 createdAt;
        uint64 lockDeadline;
        uint64 startedAt;
        uint64 endsAt;
        uint256 cover;
        uint256 totalFee;
        uint256 claimPaid;
        bytes32 utrHash;
        bytes32 buyerId;
    }

    /// One insurer's part of a policy.
    struct Share {
        address insurer;
        InsurancePool pool;
        uint32 shareBps;
        uint256 cover;
        uint256 fee;
        uint256 margin;
        uint256 paid;
    }

    struct InsurerInfo {
        InsurancePool pool;
        uint16 marginBps;
        bool active;
        bool known;
    }

    // ---------------------------------------------------------------- constants

    bytes32 public constant OFFER_TYPEHASH =
        keccak256("Offer(uint16 coverPct,uint32 feeBps,uint32 shareBps,uint32 startRateBps,uint16 lockBps)");
    bytes32 public constant QUOTE_TYPEHASH = keccak256(
        "Quote(string tradeId,address insurer,address seller,uint64 tradeMicroUsdc,uint64 tradePaise,uint64 expiresAt,Offer[] offers)Offer(uint16 coverPct,uint32 feeBps,uint32 shareBps,uint32 startRateBps,uint16 lockBps)"
    );

    uint256 private constant BPS = 10_000;
    /// Per-offer fee band, in bps of the trade amount: 0.1% to 10%.
    uint32 public constant MIN_FEE_BPS = 10;
    uint32 public constant MAX_FEE_BPS = 1_000;
    uint16 public constant MAX_COVER_PCT = 150;
    uint256 public constant MAX_PICKS = 5;
    uint256 public constant MAX_OFFERS = 8;
    /// India Standard Time is UTC+5:30; bank hold dates are IST calendar days.
    uint256 private constant IST_OFFSET = 19_800;

    // ---------------------------------------------------------------- state

    IERC20 public immutable usdc;
    AttestationVerifier public immutable verifier;

    address public escrow;
    address public recoveryAgent;
    /// Holds the buyer's lock and the buyer's money waiting on a review.
    IBuyerLock public buyerLock;
    /// The highest lock an offer may ask for, in bps of the trade amount.
    uint16 public maxLockBps;

    mapping(address insurer => InsurerInfo) public insurers;
    address[] private _insurerList;

    /// How long after createPolicy the seller has to lock; after it anyone may cancel.
    uint64 public lockWindow;
    /// How long after the cover period a hold dated inside it may still be claimed; close waits for it.
    uint64 public claimGrace;
    uint64 public minCoverDuration;
    uint64 public maxCoverDuration;

    mapping(bytes32 key => Policy) private _policies;
    mapping(bytes32 key => Share[]) private _shares;

    /// What each seller owes back after a paid claim, in total and per pool (sums of the per-policy amounts below).
    mapping(address seller => uint256) public debtOf;
    mapping(address seller => mapping(address pool => uint256)) public poolDebt;
    /// What one claimed policy still owes: `policyDebt = buyerDebt + Σ shareDebt`. `buyerDebt` is what the claim took
    /// from the buyer's lock; `shareDebt` (same index as `getShares`) and `poolDebt` cover only the pools.
    mapping(bytes32 key => uint256) public policyDebt;
    mapping(bytes32 key => uint256) public buyerDebt;
    mapping(bytes32 key => mapping(uint256 shareIndex => uint256)) public shareDebt;
    /// The policy's lock in bps: the highest `lockBps` among its picks. Escrow reads it at release.
    mapping(bytes32 key => uint16) public lockBpsOf;
    /// Each seller's claimed policies in claim order; `repay` pays them oldest first, from `_debtHead`.
    mapping(address seller => bytes32[]) private _debtQueue;
    mapping(address seller => uint256) private _debtHead;
    /// Insurer margins earned at release, waiting for the insurer to withdraw them.
    mapping(address insurer => uint256) public marginOwed;
    /// A write-off the recovery agent proposed and the owner has yet to confirm.
    mapping(bytes32 key => bytes32 evidenceHash) public writeOffProposal;

    // ---------------------------------------------------------------- events and errors

    event InsurerRegistered(address indexed insurer, address indexed pool, uint16 marginBps);
    event InsurerActiveSet(address indexed insurer, bool active);
    event EscrowSet(address indexed escrow);
    event RecoveryAgentSet(address indexed agent);
    event BuyerLockSet(address indexed buyerLock);
    event MaxLockBpsSet(uint16 maxLockBps);
    event PolicyLockSet(bytes32 indexed key, uint16 lockBps);
    event ForfeitPaid(bytes32 indexed key, address indexed pool, uint256 amount);
    event WindowsSet(uint64 lockWindow, uint64 claimGrace, uint64 minCoverDuration, uint64 maxCoverDuration);
    event PolicyCreated(
        bytes32 indexed key, string tradeId, address indexed seller, address indexed buyer, uint16 coverPct, uint256 cover, uint256 totalFee, uint64 coverDuration
    );
    event ShareTaken(bytes32 indexed key, address indexed insurer, address pool, uint32 shareBps, uint256 cover, uint256 fee, uint256 margin);
    event PolicyLocked(bytes32 indexed key);
    event PolicyActivated(bytes32 indexed key, bytes32 utrHash, uint64 startedAt, uint64 endsAt);
    event FeePaid(bytes32 indexed key, address indexed insurer, uint256 margin, uint256 poolFee);
    event PolicyCancelled(bytes32 indexed key, uint256 feeRefunded);
    event Claimed(bytes32 indexed key, address indexed seller, uint256 held, uint256 paid, uint64 holdDate);
    event PolicyClosed(bytes32 indexed key);
    event MarginWithdrawn(address indexed insurer, address indexed to, uint256 amount);
    event Repaid(address indexed seller, uint256 amount, uint256 remainingDebt);
    event PolicyRepaid(bytes32 indexed key, uint256 amount, uint256 remainingDebt);
    event WriteOffProposed(bytes32 indexed key, bytes32 evidenceHash, address indexed by);
    event WrittenOff(bytes32 indexed key, address indexed seller, uint256 amount, bytes32 evidenceHash, address indexed confirmedBy);

    error ZeroAddress();
    error NotEscrow(address caller);
    error NotRecoveryAgent(address caller);
    error NotSeller(address caller);
    error NotClaimant(address caller);
    error PolicyExists(bytes32 key);
    error WrongStatus(Status status);
    error SellerHasDebt(address seller, uint256 debt);
    error BadCoverPct(uint16 coverPct);
    error BadCoverDuration(uint64 coverDuration);
    error BadPickCount(uint256 count);
    error ZeroAmount();
    error PickRejected(uint256 index, PickError reason);
    error SharesNotFull(uint256 sum);
    error LockMismatch(address buyer, uint256 amount);
    error LockWindowClosed(uint64 lockDeadline);
    error LockWindowOpen(uint64 lockDeadline);
    error ClaimWindowClosed(uint256 lastClaimTime);
    error CoverStillRunning(uint256 closesAt);
    error HoldUtrMismatch();
    error HoldOutsidePeriod(uint64 holdDate);
    error BadRepayAmount(uint256 amount, uint256 debt);
    error NoProposal();
    error AlreadyWrittenOff();
    error InvalidSettings();
    error PoolMismatch();
    error PoolInUse(address pool);
    error NothingOwed();
    error NotBuyerLock(address caller);
    error NoBuyerLock();

    modifier onlyEscrow() {
        if (msg.sender != escrow) revert NotEscrow(msg.sender);
        _;
    }

    // ---------------------------------------------------------------- setup

    constructor(IERC20 usdc_, AttestationVerifier verifier_, address owner_)
        EIP712("TaintZero Quote", "1")
        Ownable(owner_)
    {
        if (address(usdc_) == address(0) || address(verifier_) == address(0)) revert ZeroAddress();
        usdc = usdc_;
        verifier = verifier_;
        _setWindows(30 minutes, 3 days, 1 hours, 90 days);
        maxLockBps = 3_000;
    }

    /// Associates PolicyManager with USDC on Hedera (it holds fees and repayments in transit).
    function associateUsdc() external onlyOwner {
        _associate(address(usdc));
    }

    /// Lets `insurer` sign quotes, backed by `pool`, earning `marginBps` of each fee it takes (capped at its fee).
    function registerInsurer(address insurer, InsurancePool pool, uint16 marginBps) external onlyOwner {
        if (insurer == address(0) || address(pool) == address(0)) revert ZeroAddress();
        if (pool.insurer() != insurer || address(pool.usdc()) != address(usdc) || marginBps > MAX_FEE_BPS) revert PoolMismatch();
        InsurerInfo storage info = insurers[insurer];
        if (!info.known) _insurerList.push(insurer);
        // A pool still carrying cover or owed repayments can't be swapped out: its policies would lose their pool.
        else if (address(info.pool) != address(pool) &&(info.pool.reserved() > 0 || info.pool.receivable() > 0)) revert PoolInUse(address(info.pool));
        insurers[insurer] = InsurerInfo({pool: pool, marginBps: marginBps, active: true, known: true});
        emit InsurerRegistered(insurer, address(pool), marginBps);
    }

    /// Stops (or restarts) an insurer's new quotes being accepted; open policies are unaffected.
    function setInsurerActive(address insurer, bool active) external onlyOwner {
        if (!insurers[insurer].known) revert PoolMismatch();
        insurers[insurer].active = active;
        emit InsurerActiveSet(insurer, active);
    }

    function setEscrow(address escrow_) external onlyOwner {
        if (escrow_ == address(0)) revert ZeroAddress();
        escrow = escrow_;
        emit EscrowSet(escrow_);
    }

    function setRecoveryAgent(address agent) external onlyOwner {
        if (agent == address(0)) revert ZeroAddress();
        recoveryAgent = agent;
        emit RecoveryAgentSet(agent);
    }

    function setBuyerLock(address buyerLock_) external onlyOwner {
        if (buyerLock_ == address(0)) revert ZeroAddress();
        buyerLock = IBuyerLock(buyerLock_);
        emit BuyerLockSet(buyerLock_);
    }

    /// Applies to new policies; open ones keep their lock.
    function setMaxLockBps(uint16 maxLockBps_) external onlyOwner {
        if (maxLockBps_ > BPS) revert InvalidSettings();
        maxLockBps = maxLockBps_;
        emit MaxLockBpsSet(maxLockBps_);
    }

    function setWindows(uint64 lockWindow_, uint64 claimGrace_, uint64 minCover_, uint64 maxCover_) external onlyOwner {
        _setWindows(lockWindow_, claimGrace_, minCover_, maxCover_);
    }

    function _setWindows(uint64 lockWindow_, uint64 claimGrace_, uint64 minCover_, uint64 maxCover_) private {
        if (lockWindow_ == 0 || minCover_ == 0 || maxCover_ < minCover_) revert InvalidSettings();
        lockWindow = lockWindow_;
        claimGrace = claimGrace_;
        minCoverDuration = minCover_;
        maxCoverDuration = maxCover_;
        emit WindowsSet(lockWindow_, claimGrace_, minCover_, maxCover_);
    }

    // ---------------------------------------------------------------- 1. create

    /**
     * @notice The seller insures a trade with one or more insurers' quotes. Approve this contract on USDC for the
     *         total fee first (Σ tradeMicroUsdc × feeBps × takeShareBps ÷ 10^8).
     * @param coverPct      The cover level every pick must be at (its offer's coverPct).
     * @param coverDuration Seconds the cover runs, counted from the escrow release.
     * @param pass          The buyer's wallet pass, naming this seller; the policy's buyer is `pass.buyerWallet`.
     */
    function createPolicy(
        string calldata tradeId,
        uint16 coverPct,
        uint64 coverDuration,
        Pick[] calldata picks,
        AttestationVerifier.PassAttestation calldata pass,
        bytes calldata passSig
    ) external nonReentrant returns (bytes32 key) {
        key = keccak256(bytes(tradeId));
        Policy storage p = _policies[key];
        if (p.status != Status.None) revert PolicyExists(key);
        if (debtOf[msg.sender] != 0) revert SellerHasDebt(msg.sender, debtOf[msg.sender]);
        if (coverPct == 0 || coverPct > MAX_COVER_PCT) revert BadCoverPct(coverPct);
        if (coverDuration < minCoverDuration || coverDuration > maxCoverDuration) revert BadCoverDuration(coverDuration);
        if (picks.length == 0 || picks.length > MAX_PICKS) revert BadPickCount(picks.length);

        uint64 trade = picks[0].quote.tradeMicroUsdc;
        uint64 paise = picks[0].quote.tradePaise;
        if (trade == 0 || paise == 0) revert ZeroAmount();
        uint256 cover = uint256(trade) * coverPct / 100;
        if (cover == 0) revert ZeroAmount();

        uint256 totalFee = _takeShares(key, msg.sender, coverPct, trade, paise, cover, picks);

        (bytes32 buyerId,,) = verifier.verifyWalletPass(key, pass.buyerWallet, msg.sender, pass, passSig);

        p.seller = msg.sender;
        p.buyer = pass.buyerWallet;
        p.tradeMicroUsdc = trade;
        p.tradePaise = paise;
        p.coverPct = coverPct;
        p.status = Status.Created;
        p.coverDuration = coverDuration;
        p.createdAt = uint64(block.timestamp);
        p.lockDeadline = uint64(block.timestamp) + lockWindow;
        p.cover = cover;
        p.totalFee = totalFee;
        p.buyerId = buyerId;

        Share[] storage shares = _shares[key];
        for (uint256 i; i < shares.length; ++i) {
            if (shares[i].cover > 0) shares[i].pool.reserve(key, shares[i].cover);
        }
        if (totalFee > 0) usdc.safeTransferFrom(msg.sender, address(this), totalFee);

        emit PolicyCreated(key, tradeId, msg.sender, pass.buyerWallet, coverPct, cover, totalFee, coverDuration);
    }

    function _takeShares(
        bytes32 key,
        address seller,
        uint16 coverPct,
        uint64 trade,
        uint64 paise,
        uint256 cover,
        Pick[] calldata picks
    ) private returns (uint256 totalFee) {
        uint256 shareSum;
        uint256 coverLeft = cover;
        uint16 lockBps;
        Share[] storage shares = _shares[key];
        for (uint256 i; i < picks.length; ++i) {
            Pick calldata k = picks[i];
            PickError e = _pickError(key, seller, coverPct, trade, paise, k);
            if (e == PickError.None) {
                for (uint256 j; j < i; ++j) {
                    if (picks[j].quote.insurer == k.quote.insurer) e = PickError.DuplicateInsurer;
                }
            }
            if (e != PickError.None) revert PickRejected(i, e);

            shareSum += k.takeShareBps;
            uint256 shareCover = i == picks.length - 1 ? coverLeft : cover * k.takeShareBps / BPS;
            if (shareCover > coverLeft) shareCover = coverLeft;
            coverLeft -= shareCover;

            InsurerInfo storage info = insurers[k.quote.insurer];
            uint16 offerLock = k.quote.offers[k.offerIndex].lockBps;
            if (offerLock > lockBps) lockBps = offerLock;
            uint256 fee = uint256(trade) * k.quote.offers[k.offerIndex].feeBps * k.takeShareBps / 1e8;
            uint256 margin = uint256(trade) * info.marginBps * k.takeShareBps / 1e8;
            if (margin > fee) margin = fee;
            totalFee += fee;

            shares.push(Share({insurer: k.quote.insurer, pool: info.pool, shareBps: k.takeShareBps, cover: shareCover, fee: fee, margin: margin, paid: 0}));
            emit ShareTaken(key, k.quote.insurer, address(info.pool), k.takeShareBps, shareCover, fee, margin);
        }
        if (shareSum != BPS) revert SharesNotFull(shareSum);
        // The highest lock among the picks applies to the whole policy.
        if (lockBps > 0) {
            if (address(buyerLock) == address(0)) revert NoBuyerLock();
            lockBpsOf[key] = lockBps;
            emit PolicyLockSet(key, lockBps);
        }
    }

    function _pickError(bytes32 key, address seller, uint16 coverPct, uint64 trade, uint64 paise, Pick calldata k)
        private
        view
        returns (PickError)
    {
        Quote calldata q = k.quote;
        if (!insurers[q.insurer].active) return PickError.NotRegistered;
        if (keccak256(bytes(q.tradeId)) != key) return PickError.WrongTrade;
        if (q.seller != seller) return PickError.WrongSeller;
        if (q.tradeMicroUsdc != trade || q.tradePaise != paise) return PickError.AmountsDiffer;
        if (block.timestamp > q.expiresAt) return PickError.Expired;
        if (q.offers.length > MAX_OFFERS) return PickError.TooManyOffers;
        if (k.offerIndex >= q.offers.length) return PickError.BadOfferIndex;
        Offer calldata o = q.offers[k.offerIndex];
        if (o.coverPct != coverPct) return PickError.CoverMismatch;
        if (k.takeShareBps == 0 || k.takeShareBps > o.shareBps || k.takeShareBps > BPS) return PickError.BadShare;
        if (o.feeBps < MIN_FEE_BPS || o.feeBps > MAX_FEE_BPS) return PickError.FeeOutOfBand;
        if (o.lockBps > maxLockBps) return PickError.LockTooHigh;
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(hashQuote(q), k.signature);
        if (err != ECDSA.RecoverError.NoError || signer != q.insurer) return PickError.BadSignature;
        return PickError.None;
    }

    // ---------------------------------------------------------------- 2–3. escrow hooks

    /// Escrow.lock: the escrowed USDC must be exactly the policy's trade amount, for the pass's buyer.
    function onLocked(bytes32 key, address seller, address buyer, uint256 amount) external onlyEscrow {
        Policy storage p = _policies[key];
        if (p.status != Status.Created) revert WrongStatus(p.status);
        if (seller != p.seller) revert NotSeller(seller);
        if (buyer != p.buyer || amount != p.tradeMicroUsdc) revert LockMismatch(buyer, amount);
        if (block.timestamp > p.lockDeadline) revert LockWindowClosed(p.lockDeadline);
        p.status = Status.Locked;
        emit PolicyLocked(key);
    }

    /// Escrow.release: the cover period starts and the held fees go out: the margin is credited to the insurer (it
    /// withdraws it, so a wallet that can't receive USDC never blocks a release), the rest goes to its pool.
    function onReleased(bytes32 key, bytes32 utrHash) external onlyEscrow nonReentrant {
        Policy storage p = _policies[key];
        if (p.status != Status.Locked) revert WrongStatus(p.status);
        p.status = Status.Active;
        p.utrHash = utrHash;
        p.startedAt = uint64(block.timestamp);
        p.endsAt = uint64(block.timestamp) + p.coverDuration;
        emit PolicyActivated(key, utrHash, p.startedAt, p.endsAt);

        Share[] storage shares = _shares[key];
        for (uint256 i; i < shares.length; ++i) {
            Share storage s = shares[i];
            uint256 poolFee = s.fee - s.margin;
            if (s.margin > 0) marginOwed[s.insurer] += s.margin;
            if (poolFee > 0) {
                usdc.safeTransfer(address(s.pool), poolFee);
                s.pool.receiveFee(key, poolFee);
            }
            emit FeePaid(key, s.insurer, s.margin, poolFee);
        }
    }

    /// An insurer takes its margins, to its own wallet or `to`.
    function withdrawMargin(address to) external nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        uint256 amount = marginOwed[msg.sender];
        if (amount == 0) revert ZeroAmount();
        marginOwed[msg.sender] = 0;
        usdc.safeTransfer(to, amount);
        emit MarginWithdrawn(msg.sender, to, amount);
    }

    /// Escrow.refundOnMismatch / expire: the trade didn't happen. Fees back to the seller, cover unreserved.
    function onCancelled(bytes32 key) external onlyEscrow nonReentrant {
        Policy storage p = _policies[key];
        if (p.status != Status.Locked) revert WrongStatus(p.status);
        _cancel(key, p);
    }

    /// A policy the seller never locked: after the lock window anyone may cancel it, so its cover stops being reserved.
    function cancel(string calldata tradeId) external nonReentrant {
        bytes32 key = keccak256(bytes(tradeId));
        Policy storage p = _policies[key];
        if (p.status != Status.Created) revert WrongStatus(p.status);
        if (block.timestamp <= p.lockDeadline) revert LockWindowOpen(p.lockDeadline);
        _cancel(key, p);
    }

    function _cancel(bytes32 key, Policy storage p) private {
        p.status = Status.Cancelled;
        Share[] storage shares = _shares[key];
        for (uint256 i; i < shares.length; ++i) {
            shares[i].pool.unreserve(key);
        }
        if (p.totalFee > 0) usdc.safeTransfer(p.seller, p.totalFee);
        emit PolicyCancelled(key, p.totalFee);
    }

    // ---------------------------------------------------------------- 4. claim or close

    /**
     * @notice A lien froze the seller's money: pays min(amount held, cover) now, split by share, and records it as
     *         the seller's debt. The hold must be signed by the attester, name the UTR recorded at release, be dated
     *         (IST day) inside the cover period, and never have been claimed.
     */
    function claim(string calldata tradeId, AttestationVerifier.HoldAttestation calldata hold, bytes calldata sig)
        external
        nonReentrant
    {
        bytes32 key = keccak256(bytes(tradeId));
        Policy storage p = _policies[key];
        if (msg.sender != p.seller && msg.sender != recoveryAgent) revert NotClaimant(msg.sender);
        if (p.status != Status.Active) revert WrongStatus(p.status);
        uint256 lastClaimTime = uint256(p.endsAt) + claimGrace;
        if (block.timestamp > lastClaimTime) revert ClaimWindowClosed(lastClaimTime);

        (bytes32 utrHash, uint64 amountPaise, uint64 holdDate) = verifier.verifyHold(key, hold, sig);
        if (utrHash != p.utrHash) revert HoldUtrMismatch();
        if (holdDate < istDayStart(p.startedAt) || holdDate > p.endsAt) revert HoldOutsidePeriod(holdDate);

        uint256 held = uint256(amountPaise) * p.tradeMicroUsdc / p.tradePaise;
        uint256 payout = held < p.cover ? held : p.cover;
        p.status = Status.Claimed;

        // The buyer's lock pays first (BuyerLock also opens a review); the pools pay the rest by share. Every pool is
        // still settled (`pay` with 0 frees its reservation).
        uint256 used;
        if (lockBpsOf[key] > 0) used = buyerLock.onClaim(key, p.seller, payout);
        uint256 rest = payout - used;
        buyerDebt[key] = used;

        Share[] storage shares = _shares[key];
        uint256 left = rest;
        uint256 paid = used;
        for (uint256 i; i < shares.length; ++i) {
            Share storage s = shares[i];
            uint256 part = i == shares.length - 1 ? left : rest * s.shareBps / BPS;
            if (part > left) part = left;
            if (part > s.cover) part = s.cover;
            left -= part;
            s.paid = part;
            paid += part;
            shareDebt[key][i] = part;
            poolDebt[p.seller][address(s.pool)] += part;
            s.pool.pay(key, p.seller, part);
        }
        p.claimPaid = paid;
        policyDebt[key] = paid;
        if (paid > 0) _debtQueue[p.seller].push(key);
        debtOf[p.seller] += paid;
        emit Claimed(key, p.seller, held, paid, holdDate);
    }

    /// No claim: after the cover period and the claim grace, anyone may close the policy and free the cover.
    function close(string calldata tradeId) external nonReentrant {
        bytes32 key = keccak256(bytes(tradeId));
        Policy storage p = _policies[key];
        if (p.status != Status.Active) revert WrongStatus(p.status);
        uint256 closesAt = uint256(p.endsAt) + claimGrace;
        if (block.timestamp <= closesAt) revert CoverStillRunning(closesAt);
        p.status = Status.Closed;
        Share[] storage shares = _shares[key];
        for (uint256 i; i < shares.length; ++i) {
            shares[i].pool.unreserve(key);
        }
        emit PolicyClosed(key);
    }

    // ---------------------------------------------------------------- 5. repay or write off

    /**
     * @notice The seller pays back `amount` of its debt. It goes to the seller's claimed policies oldest first; within
     *         a policy, to its pools pro rata to what each is still owed. Each share pays the pool that carried it,
     *         so a later pool change never strands a repayment.
     */
    function repay(uint256 amount) external nonReentrant {
        uint256 debt = debtOf[msg.sender];
        if (amount == 0 || amount > debt) revert BadRepayAmount(amount, debt);
        debtOf[msg.sender] = debt - amount;
        usdc.safeTransferFrom(msg.sender, address(this), amount);

        bytes32[] storage queue = _debtQueue[msg.sender];
        uint256 head = _debtHead[msg.sender];
        uint256 left = amount;
        while (left > 0) {
            bytes32 key = queue[head];
            uint256 owed = policyDebt[key];
            uint256 take = left < owed ? left : owed;
            if (take > 0) _repayPolicy(msg.sender, key, take, owed);
            left -= take;
            if (take == owed) ++head;
        }
        _debtHead[msg.sender] = head;
        emit Repaid(msg.sender, amount, debt - amount);
    }

    /// Pays `take` of one policy's `owed` debt: the buyer's taken lock first (to BuyerLock, or to the pools if the
    /// buyer's lock was forfeited), then its shares' pools, pro rata to each share's remaining debt.
    function _repayPolicy(address seller, bytes32 key, uint256 take, uint256 owed) private {
        uint256 bDebt = buyerDebt[key];
        uint256 toBuyer = take < bDebt ? take : bDebt;
        if (toBuyer > 0) {
            buyerDebt[key] = bDebt - toBuyer;
            if (buyerLock.isForfeited(key)) {
                _forfeitToPools(key, toBuyer);
            } else {
                usdc.safeTransfer(address(buyerLock), toBuyer);
                buyerLock.onRepaid(key, toBuyer);
            }
        }
        policyDebt[key] = owed - take;
        emit PolicyRepaid(key, take, owed - take);

        uint256 poolTake = take - toBuyer;
        if (poolTake == 0) return;
        uint256 poolOwed = owed - bDebt;
        Share[] storage shares = _shares[key];
        uint256 n = shares.length;
        uint256[] memory parts = new uint256[](n);
        uint256 left = poolTake;
        for (uint256 i; i < n; ++i) {
            uint256 part = poolTake * shareDebt[key][i] / poolOwed;
            parts[i] = part;
            left -= part;
        }
        // Rounding remainder: to the shares that are still owed, in order.
        for (uint256 i; i < n && left > 0; ++i) {
            uint256 room = shareDebt[key][i] - parts[i];
            uint256 extra = left < room ? left : room;
            parts[i] += extra;
            left -= extra;
        }
        for (uint256 i; i < n; ++i) {
            if (parts[i] == 0) continue;
            InsurancePool pool = shares[i].pool;
            shareDebt[key][i] -= parts[i];
            poolDebt[seller][address(pool)] -= parts[i];
            usdc.safeTransfer(address(pool), parts[i]);
            pool.receiveRepayment(parts[i]);
        }
    }

    /// BuyerLock: a forfeited buyer's money (already sent here) goes to the policy's pools.
    function onForfeit(bytes32 key, uint256 amount) external nonReentrant {
        if (msg.sender != address(buyerLock)) revert NotBuyerLock(msg.sender);
        _forfeitToPools(key, amount);
    }

    /// Splits `amount` among the policy's pools by share, the rounding remainder to the last. Raises each pool's
    /// balance without touching its receivable (no pool paid this money out).
    function _forfeitToPools(bytes32 key, uint256 amount) private {
        Share[] storage shares = _shares[key];
        uint256 left = amount;
        for (uint256 i; i < shares.length; ++i) {
            uint256 part = i == shares.length - 1 ? left : amount * shares[i].shareBps / BPS;
            left -= part;
            if (part == 0) continue;
            InsurancePool pool = shares[i].pool;
            usdc.safeTransfer(address(pool), part);
            pool.receiveForfeit(key, part);
            emit ForfeitPaid(key, address(pool), part);
        }
    }
    /// The recovery agent proposes writing off a claimed policy's unrecovered debt, with the evidence pack's hash.
    function writeOff(string calldata tradeId, bytes32 evidenceHash) external {
        if (msg.sender != recoveryAgent) revert NotRecoveryAgent(msg.sender);
        bytes32 key = keccak256(bytes(tradeId));
        Policy storage p = _policies[key];
        if (p.status != Status.Claimed) revert WrongStatus(p.status);
        if (p.writtenOff) revert AlreadyWrittenOff();
        if (policyDebt[key] == 0) revert NothingOwed();
        if (evidenceHash == 0) revert NoProposal();
        writeOffProposal[key] = evidenceHash;
        emit WriteOffProposed(key, evidenceHash, msg.sender);
    }

    /// A team member (the owner) co-signs the proposed write-off: what this policy still owes is cleared and its pools
    /// (and the buyer, for any lock the claim took) keep the loss. The seller's debts on other policies stay.
    function confirmWriteOff(string calldata tradeId) external onlyOwner nonReentrant {
        bytes32 key = keccak256(bytes(tradeId));
        Policy storage p = _policies[key];
        bytes32 evidenceHash = writeOffProposal[key];
        if (evidenceHash == 0) revert NoProposal();
        if (p.writtenOff) revert AlreadyWrittenOff();
        p.writtenOff = true;
        delete writeOffProposal[key];

        // Only what this policy still owes: other policies' debts are untouched.
        // The buyer's taken lock is lost along with the pools' share.
        uint256 total = policyDebt[key];
        policyDebt[key] = 0;
        buyerDebt[key] = 0;
        Share[] storage shares = _shares[key];
        for (uint256 i; i < shares.length; ++i) {
            uint256 part = shareDebt[key][i];
            if (part == 0) continue;
            shareDebt[key][i] = 0;
            poolDebt[p.seller][address(shares[i].pool)] -= part;
            shares[i].pool.writeOff(part);
        }
        debtOf[p.seller] -= total;
        emit WrittenOff(key, p.seller, total, evidenceHash, msg.sender);
    }

    // ---------------------------------------------------------------- views

    function getPolicy(string calldata tradeId) external view returns (Policy memory) {
        return _policies[keccak256(bytes(tradeId))];
    }

    function getPolicyByKey(bytes32 key) external view returns (Policy memory) {
        return _policies[key];
    }

    function getShares(string calldata tradeId) external view returns (Share[] memory) {
        return _shares[keccak256(bytes(tradeId))];
    }

    function insurerList() external view returns (address[] memory) {
        return _insurerList;
    }

    /// Dry run for the seller agent: would this pick be accepted for `seller` at `coverPct`? (Duplicates aside.)
    function checkPick(address seller, uint16 coverPct, Pick calldata pick) external view returns (PickError) {
        Quote calldata q = pick.quote;
        return _pickError(keccak256(bytes(q.tradeId)), seller, coverPct, q.tradeMicroUsdc, q.tradePaise, pick);
    }

    /// The EIP-712 digest an insurer signs for `q`.
    function hashQuote(Quote calldata q) public view returns (bytes32) {
        uint256 n = q.offers.length;
        bytes32[] memory offerHashes = new bytes32[](n);
        for (uint256 i; i < n; ++i) {
            Offer calldata o = q.offers[i];
            offerHashes[i] = keccak256(abi.encode(OFFER_TYPEHASH, o.coverPct, o.feeBps, o.shareBps, o.startRateBps, o.lockBps));
        }
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    QUOTE_TYPEHASH,
                    keccak256(bytes(q.tradeId)),
                    q.insurer,
                    q.seller,
                    q.tradeMicroUsdc,
                    q.tradePaise,
                    q.expiresAt,
                    keccak256(abi.encodePacked(offerHashes))
                )
            )
        );
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    function tradeKeyOf(string calldata tradeId) external pure returns (bytes32) {
        return keccak256(bytes(tradeId));
    }

    /// Start of the IST calendar day that contains `t` (unix seconds).
    function istDayStart(uint256 t) public pure returns (uint256) {
        return ((t + IST_OFFSET) / 1 days) * 1 days - IST_OFFSET;
    }
}
