// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice A second facet of the diamond "Diamond", with an event named like CounterFacet's `count`
///  function: the merged ABI has both, which one Solidity interface cannot declare.
contract PingFacet {
    event count(uint256 value);

    function ping() external returns (uint256) {
        emit count(1);
        return 1;
    }
}
