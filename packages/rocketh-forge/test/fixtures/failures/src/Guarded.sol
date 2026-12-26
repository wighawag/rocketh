// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// The shape of OpenZeppelin's Ownable.
abstract contract Guarded {
    error NotOwner();

    address internal owner = address(1);

    modifier onlyOwner() {
        _checkOwner();
        _;
    }

    function _checkOwner() internal view {
        if (msg.sender != owner) revert NotOwner();
    }
}
