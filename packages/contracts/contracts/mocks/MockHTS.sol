// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

/// Test only: stands in for Hedera's HTS system contract. Tests copy its code to 0x167 with `hardhat_setCode`.
contract MockHTS {
    /// Storage slot 0, so a test can set it at 0x167 with `hardhat_setStorageAt`. 0 means SUCCESS (22).
    int64 public forcedCode;

    event Associated(address account, address token);

    function associateToken(address account, address token) external returns (int64) {
        if (forcedCode != 0) return forcedCode;
        emit Associated(account, token);
        return 22;
    }
}
