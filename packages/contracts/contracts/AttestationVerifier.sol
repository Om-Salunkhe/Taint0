// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/**
 * @title AttestationVerifier (v2)
 * @notice Checks the EIP-712 statements the Taint Zero evidence service (`apps/evidence`) signs after it proves a fact
 *         about a real bank account. It holds no funds. It answers one question for PolicyManager and Escrow:
 *         "is this proof genuine, for this trade, fresh, and not used before?"
 *
 *         | Statement       | Used by        | Burns (one use)                      |
 *         | --------------- | -------------- | ------------------------------------ |
 *         | PassAttestation | PolicyManager  | the pass digest                      |
 *         | Attestation     | Escrow         | the UTR hash (passed payment_match)  |
 *         |   (pass=false)  | Escrow         | the digest (failed payment_match)    |
 *         | HoldAttestation | PolicyManager  | the hold reference hash              |
 *
 * @dev Types and domain must match `apps/evidence/src/attester.ts` byte for byte:
 *      domain { name: "TaintZero Attester", version: "1", chainId: block.chainid, verifyingContract: this }.
 *      The consuming functions change state, so only registered consumers (PolicyManager, Escrow) may call them;
 *      otherwise anyone could copy a proof from the mempool and burn it first. `check*` functions are read-only twins.
 *      Trades are identified by `tradeKey = keccak256(bytes(tradeId))`.
 */
contract AttestationVerifier is EIP712, Ownable2Step {
    // ---------------------------------------------------------------- types

    /// `pass_sbi` and `payment_match` results. Field order and types are part of the signature.
    struct Attestation {
        string tradeId;
        string check;
        bool pass;
        bytes32 buyerId;
        bytes32 utrHash;
        bool salary;
        bool ageVerified;
        uint64 proofTimestamp;
        uint64 attestedAt;
        uint64 expiresAt;
    }

    /// A passed `pass_sbi` bound to the buyer's wallet and the seller the buyer named (signed only for a passed check:
    /// no `check`/`pass` fields). Naming the seller stops anyone else from using the pass first with their own quotes.
    struct PassAttestation {
        string tradeId;
        address buyerWallet;
        address sellerWallet;
        bytes32 buyerId;
        bool salary;
        bool ageVerified;
        uint64 proofTimestamp;
        uint64 attestedAt;
        uint64 expiresAt;
    }

    /// An active hold (lien) naming the trade's UTR (signed only for a passed `hold_demo`).
    struct HoldAttestation {
        string tradeId;
        bytes32 holdRefHash;
        bytes32 utrHash;
        uint64 amountPaise;
        uint64 holdDate;
        uint64 attestedAt;
        uint64 expiresAt;
    }

    /// Why a statement is rejected. `Valid` means it would be accepted.
    enum Status {
        Valid,
        BadSignature, // malformed, or not signed by `attester`
        NotPassed, // a payment_match that should have passed didn't (or one that should have failed passed)
        WrongCheck, // a different check than this function verifies
        WrongTrade, // signed for another trade
        Expired, // block.timestamp > expiresAt
        NotYetValid, // attestedAt is further in the future than the allowed clock skew
        BadValidityWindow, // expiresAt before attestedAt, or more than MAX_VALIDITY after it
        MissingId, // a required ID (buyerId, utrHash, holdRefHash) or amount is zero
        AlreadyUsed, // the nullifier was consumed before
        WrongWallet, // a wallet pass for another buyer wallet (or for none)
        WrongSeller // a wallet pass naming another seller (or none)
    }

    /// Namespaces for nullifiers, so a pass digest can never collide with a UTR or a hold reference.
    enum Kind {
        Pass,
        Payment,
        Hold,
        FailedPayment
    }

    // ---------------------------------------------------------------- constants

    bytes32 public constant ATTESTATION_TYPEHASH = keccak256(
        "Attestation(string tradeId,string check,bool pass,bytes32 buyerId,bytes32 utrHash,bool salary,bool ageVerified,uint64 proofTimestamp,uint64 attestedAt,uint64 expiresAt)"
    );
    bytes32 public constant PASS_ATTESTATION_TYPEHASH = keccak256(
        "PassAttestation(string tradeId,address buyerWallet,address sellerWallet,bytes32 buyerId,bool salary,bool ageVerified,uint64 proofTimestamp,uint64 attestedAt,uint64 expiresAt)"
    );
    bytes32 public constant HOLD_ATTESTATION_TYPEHASH = keccak256(
        "HoldAttestation(string tradeId,bytes32 holdRefHash,bytes32 utrHash,uint64 amountPaise,uint64 holdDate,uint64 attestedAt,uint64 expiresAt)"
    );

    bytes32 private constant CHECK_PAYMENT = keccak256("payment_match");

    /// The evidence service signs for 30 minutes. A longer window means a misused key, so it is refused.
    uint64 public constant MAX_VALIDITY = 30 minutes;
    /// Tolerance for the evidence server's clock running ahead of Hedera consensus time.
    uint64 public constant MAX_CLOCK_SKEW = 5 minutes;

    // ---------------------------------------------------------------- state

    /// The evidence service's signing address. Only its signatures are accepted.
    address public attester;
    /// Contracts allowed to consume statements (PolicyManager, Escrow).
    mapping(address consumer => bool allowed) public isConsumer;
    /// Consumed one-time IDs, namespaced per kind.
    mapping(bytes32 nullifier => bool used) public usedNullifiers;

    // ---------------------------------------------------------------- events and errors

    event AttesterUpdated(address indexed previous, address indexed current);
    event ConsumerUpdated(address indexed consumer, bool allowed);
    event AttestationConsumed(Kind indexed kind, bytes32 indexed tradeKey, bytes32 indexed nullifier, bytes32 digest);

    error AttestationRejected(Status status);
    error NotConsumer(address caller);
    error ZeroAddress();

    modifier onlyConsumer() {
        if (!isConsumer[msg.sender]) revert NotConsumer(msg.sender);
        _;
    }

    // ---------------------------------------------------------------- setup

    /**
     * @param attester_ The evidence service's signer (`GET /v1/attester` → `signer`).
     * @param owner_    The admin. Can rotate the attester and set consumers; cannot consume proofs.
     */
    constructor(address attester_, address owner_) EIP712("TaintZero Attester", "1") Ownable(owner_) {
        _setAttester(attester_);
    }

    /// Rotate the evidence service's key, for example after a leak. In-flight statements from the old key fail.
    function setAttester(address attester_) external onlyOwner {
        _setAttester(attester_);
    }

    /// Allow or remove a consuming contract (PolicyManager, Escrow).
    function setConsumer(address consumer, bool allowed) external onlyOwner {
        if (consumer == address(0)) revert ZeroAddress();
        isConsumer[consumer] = allowed;
        emit ConsumerUpdated(consumer, allowed);
    }

    function _setAttester(address attester_) private {
        if (attester_ == address(0)) revert ZeroAddress();
        emit AttesterUpdated(attester, attester_);
        attester = attester_;
    }

    // ---------------------------------------------------------------- consume (consumers only)

    /**
     * @notice A passed `pass_sbi` for `tradeKey`, bound to `buyer` and to `seller`. One use per pass.
     * @return buyerId The buyer's private ID. @return salary @return ageVerified Risk signals.
     */
    function verifyWalletPass(
        bytes32 tradeKey,
        address buyer,
        address seller,
        PassAttestation calldata p,
        bytes calldata signature
    ) external onlyConsumer
        returns (bytes32 buyerId, bool salary, bool ageVerified)
    {
        bytes32 digest = hashPassAttestation(p);
        (Status status, bytes32 nullifier) = _checkPass(tradeKey, buyer, seller, p, signature, digest);
        _burn(status, nullifier, Kind.Pass, tradeKey, digest);
        return (p.buyerId, p.salary, p.ageVerified);
    }

    /// A passed `payment_match` for `tradeKey`. One use per UTR, so one bank payment releases one trade.
    function verifyPayment(bytes32 tradeKey, Attestation calldata a, bytes calldata signature)
        external
        onlyConsumer
        returns (bytes32 utrHash)
    {
        bytes32 digest = hashAttestation(a);
        (Status status, bytes32 nullifier) = _checkPayment(tradeKey, a, signature, digest, true);
        _burn(status, nullifier, Kind.Payment, tradeKey, digest);
        return a.utrHash;
    }

    /**
     * @notice A signed `payment_match` with pass = false for `tradeKey`: the UPI proofs didn't match. One use per
     *         statement. It doesn't burn the UTR, so a later correct payment with the same UTR still releases.
     */
    function verifyFailedPayment(bytes32 tradeKey, Attestation calldata a, bytes calldata signature)
        external
        onlyConsumer
    {
        bytes32 digest = hashAttestation(a);
        (Status status, bytes32 nullifier) = _checkPayment(tradeKey, a, signature, digest, false);
        _burn(status, nullifier, Kind.FailedPayment, tradeKey, digest);
    }

    /// An active hold for `tradeKey`. One use per hold reference, so one lien pays one claim.
    function verifyHold(bytes32 tradeKey, HoldAttestation calldata h, bytes calldata signature)
        external
        onlyConsumer
        returns (bytes32 utrHash, uint64 amountPaise, uint64 holdDate)
    {
        bytes32 digest = hashHoldAttestation(h);
        (Status status, bytes32 nullifier) = _checkHold(tradeKey, h, signature, digest);
        _burn(status, nullifier, Kind.Hold, tradeKey, digest);
        return (h.utrHash, h.amountPaise, h.holdDate);
    }

    function _burn(Status status, bytes32 nullifier, Kind kind, bytes32 tradeKey, bytes32 digest) private {
        if (status != Status.Valid) revert AttestationRejected(status);
        usedNullifiers[nullifier] = true;
        emit AttestationConsumed(kind, tradeKey, nullifier, digest);
    }

    // ---------------------------------------------------------------- read-only

    function checkWalletPass(
        bytes32 tradeKey,
        address buyer,
        address seller,
        PassAttestation calldata p,
        bytes calldata signature
    ) external view returns (Status status) {
        (status,) = _checkPass(tradeKey, buyer, seller, p, signature, hashPassAttestation(p));
    }

    /// Dry run of `verifyPayment` (`passed` = true) or `verifyFailedPayment` (`passed` = false).
    function checkPayment(bytes32 tradeKey, Attestation calldata a, bytes calldata signature, bool passed)
        external
        view
        returns (Status status)
    {
        (status,) = _checkPayment(tradeKey, a, signature, hashAttestation(a), passed);
    }

    function checkHold(bytes32 tradeKey, HoldAttestation calldata h, bytes calldata signature)
        external
        view
        returns (Status status)
    {
        (status,) = _checkHold(tradeKey, h, signature, hashHoldAttestation(h));
    }

    function hashAttestation(Attestation calldata a) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    ATTESTATION_TYPEHASH,
                    keccak256(bytes(a.tradeId)),
                    keccak256(bytes(a.check)),
                    a.pass,
                    a.buyerId,
                    a.utrHash,
                    a.salary,
                    a.ageVerified,
                    a.proofTimestamp,
                    a.attestedAt,
                    a.expiresAt
                )
            )
        );
    }

    function hashPassAttestation(PassAttestation calldata p) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    PASS_ATTESTATION_TYPEHASH,
                    keccak256(bytes(p.tradeId)),
                    p.buyerWallet,
                    p.sellerWallet,
                    p.buyerId,
                    p.salary,
                    p.ageVerified,
                    p.proofTimestamp,
                    p.attestedAt,
                    p.expiresAt
                )
            )
        );
    }

    function hashHoldAttestation(HoldAttestation calldata h) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    HOLD_ATTESTATION_TYPEHASH,
                    keccak256(bytes(h.tradeId)),
                    h.holdRefHash,
                    h.utrHash,
                    h.amountPaise,
                    h.holdDate,
                    h.attestedAt,
                    h.expiresAt
                )
            )
        );
    }

    function tradeKeyOf(string calldata tradeId) external pure returns (bytes32) {
        return keccak256(bytes(tradeId));
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // ---------------------------------------------------------------- rules

    /// Signed by the attester. tryRecover rejects malformed and malleable (high-s) signatures.
    function _signed(bytes32 digest, bytes calldata signature) private view returns (bool) {
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        return err == ECDSA.RecoverError.NoError && signer == attester;
    }

    /// A sane window that has started (within the clock skew) and not ended.
    function _fresh(uint64 attestedAt, uint64 expiresAt) private view returns (Status) {
        if (expiresAt < attestedAt || expiresAt - attestedAt > MAX_VALIDITY) return Status.BadValidityWindow;
        if (attestedAt > block.timestamp + MAX_CLOCK_SKEW) return Status.NotYetValid;
        if (block.timestamp > expiresAt) return Status.Expired;
        return Status.Valid;
    }

    function _checkPass(
        bytes32 tradeKey,
        address buyer,
        address seller,
        PassAttestation calldata p,
        bytes calldata sig,
        bytes32 digest
    ) private view returns (Status, bytes32 nullifier) {
        if (!_signed(digest, sig)) return (Status.BadSignature, 0);
        if (p.buyerWallet == address(0) || p.buyerWallet != buyer) return (Status.WrongWallet, 0);
        if (p.sellerWallet == address(0) || p.sellerWallet != seller) return (Status.WrongSeller, 0);
        if (keccak256(bytes(p.tradeId)) != tradeKey) return (Status.WrongTrade, 0);
        Status s = _fresh(p.attestedAt, p.expiresAt);
        if (s != Status.Valid) return (s, 0);
        if (p.buyerId == 0) return (Status.MissingId, 0);
        nullifier = keccak256(abi.encode(Kind.Pass, digest));
        if (usedNullifiers[nullifier]) return (Status.AlreadyUsed, nullifier);
        return (Status.Valid, nullifier);
    }

    function _checkPayment(bytes32 tradeKey, Attestation calldata a, bytes calldata sig, bytes32 digest, bool passed)
        private
        view
        returns (Status, bytes32 nullifier)
    {
        if (!_signed(digest, sig)) return (Status.BadSignature, 0);
        if (a.pass != passed) return (Status.NotPassed, 0);
        if (keccak256(bytes(a.check)) != CHECK_PAYMENT) return (Status.WrongCheck, 0);
        if (keccak256(bytes(a.tradeId)) != tradeKey) return (Status.WrongTrade, 0);
        Status s = _fresh(a.attestedAt, a.expiresAt);
        if (s != Status.Valid) return (s, 0);
        if (passed) {
            if (a.utrHash == 0) return (Status.MissingId, 0);
            nullifier = keccak256(abi.encode(Kind.Payment, a.utrHash));
        } else {
            nullifier = keccak256(abi.encode(Kind.FailedPayment, digest));
        }
        if (usedNullifiers[nullifier]) return (Status.AlreadyUsed, nullifier);
        return (Status.Valid, nullifier);
    }

    function _checkHold(bytes32 tradeKey, HoldAttestation calldata h, bytes calldata sig, bytes32 digest)
        private
        view
        returns (Status, bytes32 nullifier)
    {
        if (!_signed(digest, sig)) return (Status.BadSignature, 0);
        if (keccak256(bytes(h.tradeId)) != tradeKey) return (Status.WrongTrade, 0);
        Status s = _fresh(h.attestedAt, h.expiresAt);
        if (s != Status.Valid) return (s, 0);
        if (h.holdRefHash == 0 || h.utrHash == 0 || h.amountPaise == 0) return (Status.MissingId, 0);
        nullifier = keccak256(abi.encode(Kind.Hold, h.holdRefHash));
        if (usedNullifiers[nullifier]) return (Status.AlreadyUsed, nullifier);
        return (Status.Valid, nullifier);
    }
}
