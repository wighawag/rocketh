// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

contract Counter {
    uint256 public y;

    function set(uint256 value) external {
        y = value;
    }
}
