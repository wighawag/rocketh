// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice A facet of the diamond "Diamond".
contract CounterFacet {
    bytes32 private constant SLOT = keccak256("rocketh.demo.counter");

    struct Layout {
        uint256 count;
    }

    function _layout() private pure returns (Layout storage l) {
        bytes32 slot = SLOT;
        assembly {
            l.slot := slot
        }
    }

    function count() external view returns (uint256) {
        return _layout().count;
    }

    function increment(uint256 by) external returns (uint256) {
        return _layout().count += by;
    }
}
