// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// Compiled into `logger.ts` as `Boxes.sol` is, with hardhat 3.12's `console.sol` and forge-std 1.9.4's.

import {console as hardhatConsole} from "hardhat/console.sol";
import {console as forgeConsole} from "forge-std/console.sol";

contract Logger {
    uint256 public value;

    error Refused(uint256 value);

    function set(uint256 newValue) external {
        hardhatConsole.log("hardhat: set %s by", newValue, msg.sender);
        forgeConsole.log("forge-std: set", newValue, true);
        value = newValue;
    }

    function look() external view returns (uint256) {
        forgeConsole.log("look");
        return value;
    }

    function refuse(uint256 newValue) external {
        value = newValue;
        forgeConsole.log("refuse", newValue);
        revert Refused(newValue);
    }

    function refuseToLook(uint256 newValue) external view returns (uint256) {
        forgeConsole.log("refuse to look", newValue);
        revert Refused(value + newValue);
    }
}
