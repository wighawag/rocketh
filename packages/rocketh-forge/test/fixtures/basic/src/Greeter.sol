// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {Base} from "fakestd/Base.sol";

contract Greeter is Base {
    string public greeting;

    constructor(string memory initial) {
        greeting = initial;
    }
}
