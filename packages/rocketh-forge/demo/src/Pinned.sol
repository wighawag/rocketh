// SPDX-License-Identifier: MIT
// pinned to another solc version than the rest of the demo, so forge builds it apart
pragma solidity 0.8.24;

/// @notice A contract compiled by its own solc version, deployed as "Pinned".
contract Pinned {
    function answer() external pure returns (uint256) {
        return 42;
    }
}
