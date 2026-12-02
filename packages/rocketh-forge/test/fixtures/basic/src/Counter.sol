// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

library Increment {
    function next(uint256 value, uint256 step) external pure returns (uint256) {
        return value + step;
    }
}

/// @title A counter
contract Counter {
    uint256 public x;
    address public owner;

    event Incremented(uint256 by, uint256 newValue);

    constructor(uint256 start, address initialOwner) {
        x = start;
        owner = initialOwner;
    }

    /// @notice increase the counter
    function inc(uint256 by) public {
        x = Increment.next(x, by);
        emit Incremented(by, x);
    }
}
