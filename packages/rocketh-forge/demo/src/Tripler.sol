// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @notice A library deployed on its own, as "MathLib", and linked into "Tripler".
library MathLib {
    function triple(uint256 value) external pure returns (uint256) {
        return value * 3;
    }
}

/// @notice A contract linked to the deployed "MathLib".
contract Tripler {
    function triple(uint256 value) external pure returns (uint256) {
        return MathLib.triple(value);
    }
}
