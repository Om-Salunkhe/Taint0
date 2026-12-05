// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// The one Hedera Token Service call these contracts need. HTS lives at the system address 0x167.
interface IHederaTokenService {
    function associateToken(address account, address token) external returns (int64 responseCode);
}

/**
 * @title HederaTokenAssociation
 * @notice On Hedera, an account (a contract too) must be associated with an HTS token, such as USDC, before it can
 *         hold it. `_associate` asks the HTS system contract to associate `address(this)`.
 *
 * @dev Accepts only SUCCESS (22). The deploy script checks the mirror node first and skips association when it is
 *      already done, so this never needs the "already associated" code. Gas can't be estimated for system contract
 *      calls: send the transaction with a fixed gas limit (about 1,000,000).
 */
abstract contract HederaTokenAssociation {
    address internal constant HTS = address(0x167);
    int64 internal constant HTS_SUCCESS = 22;

    event TokenAssociated(address indexed token);

    error AssociationFailed(int64 responseCode);

    function _associate(address token) internal {
        (bool ok, bytes memory ret) =
            HTS.call(abi.encodeWithSelector(IHederaTokenService.associateToken.selector, address(this), token));
        int64 rc = ok && ret.length >= 32 ? abi.decode(ret, (int64)) : int64(-1);
        if (rc != HTS_SUCCESS) revert AssociationFailed(rc);
        emit TokenAssociated(token);
    }
}
