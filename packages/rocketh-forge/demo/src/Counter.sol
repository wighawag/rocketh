// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice A plain contract, deployed as "Counter" and, deterministically, as "DeterministicCounter".
contract Counter {
    uint256 public x;
    uint256 public deployedAt;

    constructor(uint256 start) {
        x = start;
        deployedAt = block.timestamp;
    }

    function inc() external {
        x++;
    }
}
